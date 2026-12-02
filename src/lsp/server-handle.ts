import type { Logger } from "../logger";
import type { DiagnosticsPullInput, EngineSetup, LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import type { ServerCaps } from "./caps";
import { CancelledError, type LspClient, LspError, RequestTimeoutError } from "./client";
import {
  DIAGNOSTICS_CAP_MS,
  DIAGNOSTICS_QUIET_MS,
  DiagnosticsCache,
  type DiagnosticsResult,
  type LspDiagnostic,
} from "./diagnostics";
import { DocumentStore, type SyncedDoc } from "./document-store";
import { PullReadiness } from "./pull-readiness";
import {
  type Clock,
  Readiness,
  type ReadinessResult,
  type ReadinessTracker,
  systemClock,
} from "./readiness";
import {
  engineName,
  type ServerState,
  ServerSupervisor,
  type SupervisorTimeouts,
} from "./server-supervisor";

export { engineName } from "./server-supervisor";

export interface HandleTimeouts extends SupervisorTimeouts {
  /** Diagnostics: quiet time after the first fresh publish, and the wait cap. */
  diagQuietMs: number;
  diagCapMs: number;
  /**
   * Engine pull: when the engine says the answer may still change (`diagnosticsMayLag`),
   * wait this long and pull again until two answers match. 0 turns the re-pull off.
   */
  diagSettleMs: number;
}

export const DEFAULT_TIMEOUTS: HandleTimeouts = {
  shutdownMs: 2000,
  exitMs: 3000,
  initMs: 30_000,
  diagQuietMs: DIAGNOSTICS_QUIET_MS,
  diagCapMs: DIAGNOSTICS_CAP_MS,
  diagSettleMs: 120,
  // Measured on hono (433 TS files): the slowest request (cold references or prepareRename
  // on `Context`) took 1.9 s. Many MCP clients cut a tool call at 60 s (Codex CLI, Claude
  // Desktop and other TS-SDK clients); Claude Code CLI waits much longer. 40 s plus the 15 s
  // readiness cap stays under 60 s, so the agent gets this error, not the client's.
  requestMs: 40_000,
  // 5 minutes: long enough that a crash loop (seconds apart) never resets the count, short
  // enough that one crash an hour does not wear the server out.
  crashResetMs: 300_000,
};
const SETTLE_ROUNDS = 3;
/** Readiness pulls asked again after a "busy, ask again" error. */
const PULL_RETRIES = 3;

export interface ServerHandleDeps {
  runtime: Runtime;
  logger: Logger;
  provider: LanguageProvider;
  /** Realpath of the workspace root. */
  root: string;
  /** Realpath of the file whose call starts the server. */
  startFile?: string;
  clock?: Clock;
  timeouts?: Partial<HandleTimeouts>;
  /** Aborting it during start kills the process at once (used by dispose). */
  signal?: AbortSignal;
  /** Called with the display name of each engine the start tries, in order. */
  onEngine?: (name: string) => void;
}

export interface ServerStatusInfo {
  state: ServerState;
  ready: boolean;
  /** Clock time (the handle's clock) when it last became busy. */
  busySince: number;
  openDocs: number;
  pid: number | undefined;
  engine: string;
  detail?: string;
}

/** One running language server: process, JSON-RPC client, readiness, open documents. */
export class ServerHandle {
  readonly root: string;
  readonly provider: LanguageProvider;
  /** The engine's readiness strategy; chosen after the first `initialize`. */
  readiness: ReadinessTracker;

  private readonly runtime: Runtime;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timeouts: HandleTimeouts;
  private readonly sup: ServerSupervisor;
  /** Set when the engine uses the pull-diagnostics readiness strategy. */
  private pullReadiness: PullReadiness | undefined;
  private readonly docs: DocumentStore;
  private readonly diag: DiagnosticsCache;

  private constructor(deps: ServerHandleDeps) {
    this.root = deps.root;
    this.provider = deps.provider;
    this.runtime = deps.runtime;
    this.logger = deps.logger;
    this.clock = deps.clock ?? systemClock;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...deps.timeouts };
    this.sup = new ServerSupervisor(
      {
        runtime: this.runtime,
        logger: this.logger,
        provider: this.provider,
        root: this.root,
        ...(deps.startFile ? { startFile: deps.startFile } : {}),
        clock: this.clock,
        timeouts: this.timeouts,
        ...(deps.onEngine ? { onEngine: deps.onEngine } : {}),
      },
      {
        attach: (client, setup) => this.registerHandlers(client, setup),
        reset: () => {
          this.readiness.reset();
          this.diag.clear();
        },
        restarted: () => {
          for (const [path, doc] of this.docs.entries()) {
            this.sendDidOpen(path, doc);
            this.afterOpen(path);
          }
        },
      },
    );
    this.readiness = new Readiness(deps.provider.readiness.quietMs, this.clock);
    this.diag = new DiagnosticsCache(
      this.clock,
      this.timeouts.diagQuietMs,
      this.timeouts.diagCapMs,
    );
    this.docs = new DocumentStore(
      this.runtime,
      {
        open: (path, doc) => {
          this.sendDidOpen(path, doc);
          this.afterOpen(path);
        },
        change: (path, doc) => this.sendDidChange(path, doc),
        close: (path) => this.sendDidClose(path),
      },
      { gate: () => this.sup.usable() },
    );
  }

  /** Spawns the server and runs the initialize handshake. Throws if that fails. */
  static async start(deps: ServerHandleDeps): Promise<ServerHandle> {
    const handle = new ServerHandle(deps);
    await handle.sup.start(deps.signal);
    handle.chooseReadiness(handle.sup.setup as EngineSetup);
    return handle;
  }

  /** Server capabilities from the last `initialize`. */
  get caps(): ServerCaps {
    return this.sup.caps;
  }

  /** Id of the engine that serves this root, once one has started. */
  get engineId(): string | undefined {
    return this.sup.engine?.id;
  }

  get pid(): number | undefined {
    return this.sup.pid;
  }

  get status(): ServerState {
    return this.sup.state;
  }

  /** The error text of a failed server (with the last stderr lines); "" if it did not fail. */
  get failureMessage(): string {
    return this.sup.failureMessage;
  }

  /** Clock time when the current (or last) server process was spawned. */
  get launchedAt(): number {
    return this.sup.launchedAt;
  }

  /** True once a call of this handle got the failure error. */
  get failureReported(): boolean {
    return this.sup.failureReported;
  }

  /** Last stderr lines, oldest first. */
  lastStderr(n?: number): string[] {
    return this.sup.lastStderr(n);
  }

  /** Read-only view for `groot_status`. */
  statusInfo(): ServerStatusInfo {
    const { state, engine, setup } = this.sup;
    return {
      state,
      ready: this.readiness.isReady(),
      busySince: this.readiness.busySince(),
      openDocs: this.docs.paths().length,
      // A dead process's pid may be reused by another process: no RSS then.
      pid: state === "running" ? this.sup.pid : undefined,
      engine: engine ? engineName(engine) : "",
      ...(setup?.statusDetail ? { detail: setup.statusDetail } : {}),
    };
  }

  /** See `EngineSetup.callHierarchyPerProject`. */
  get callHierarchyPerProject(): boolean {
    return this.sup.setup?.callHierarchyPerProject === true;
  }

  /** `workspace/symbol`, through the engine's own search when it has one (see `EngineSetup`). */
  async workspaceSymbols(query: string, signal?: AbortSignal): Promise<unknown> {
    const own = this.sup.setup?.workspaceSymbols;
    if (own) {
      try {
        return await own(query, (m, p) => this.request(m, p, signal));
      } catch (e) {
        // After a timeout the fallback would wait as long again.
        if (e instanceof CancelledError || e instanceof RequestTimeoutError || signal?.aborted) {
          throw e;
        }
        this.logger.debug(`[lsp:${this.provider.id}] engine workspace search failed: ${e}`);
      }
    }
    return this.request("workspace/symbol", { query }, signal);
  }

  /** See `EngineSetup.workspaceSymbolPerProject`. */
  get workspaceSymbolPerProject(): boolean {
    return this.sup.setup?.workspaceSymbolPerProject === true;
  }

  /** See `EngineSetup.implementationFromUseSites`. */
  get implementationFromUseSites(): boolean {
    return this.sup.setup?.implementationFromUseSites === true;
  }

  openPaths(): string[] {
    return this.docs.paths();
  }

  isOpen(path: string): boolean {
    return this.docs.has(path);
  }

  request<T = unknown>(method: string, params?: unknown, signal?: AbortSignal): Promise<T> {
    return this.sup.request<T>(method, params, signal);
  }

  notify(method: string, params?: unknown): void {
    this.sup.notify(method, params);
  }

  /**
   * Brings the server in line with the disk (see `DocumentStore`): `didOpen` for a new
   * file, a full-text `didChange` for a changed one, `didClose` for a deleted one.
   * Returns the text and version the server now has.
   */
  async sync(path: string): Promise<SyncedDoc> {
    await this.sup.usable();
    const languageId = this.provider.languageIdFor(path) ?? this.provider.id;
    return this.docs.sync(path, languageId);
  }

  /** Version of every open document now. */
  openVersions(): Map<string, number> {
    return new Map(this.docs.paths().map((p) => [p, this.docs.version(p) ?? 0]));
  }

  /** The state the server has for an open file, without touching the disk. */
  snapshot(path: string): ReturnType<DocumentStore["peek"]> {
    return this.docs.peek(path);
  }

  /** Same as `sync`; kept for callers that only need the file to be open. */
  async open(path: string): Promise<void> {
    await this.sync(path);
  }

  /**
   * Diagnostics of an open document for its current version or newer. Pulls when the
   * server or engine supports it, else waits for the matching push (see `DiagnosticsCache`).
   */
  async diagnostics(path: string, signal?: AbortSignal): Promise<DiagnosticsResult> {
    await this.sup.usable();
    const version = this.docs.version(path);
    if (version === undefined) throw new Error("document is not open");
    const client = this.sup.client;
    // Fall back to push only when the server answered; a crash or a shutdown is the error.
    const fallBack = (e: unknown, what: string): void => {
      // A timeout is the answer too: a push wait after it would hide it.
      const stop = e instanceof CancelledError || e instanceof RequestTimeoutError;
      if (stop || client !== this.sup.client || this.sup.state !== "running") throw e;
      this.logger.debug(`[lsp:${this.provider.id}] ${what} failed, using push: ${e}`);
    };
    const setup = this.sup.setup;
    const input: DiagnosticsPullInput = {
      request: (m, p) => this.request(m, p, signal),
      path,
      uri: this.runtime.toFileUri(path),
      isOpen: (p) => this.docs.has(p),
      notify: (m, p) => client?.notify(m, p),
    };
    const engineLag = async (lag: (i: DiagnosticsPullInput) => Promise<boolean>) => {
      try {
        return await lag(input);
      } catch (e) {
        if (e instanceof CancelledError || e instanceof RequestTimeoutError) throw e;
        return true;
      }
    };
    const mayLag = async (): Promise<boolean> => {
      if (this.timeouts.diagSettleMs <= 0) return false;
      if (!setup?.diagnosticsMayLag) return true;
      return engineLag(setup.diagnosticsMayLag);
    };
    const settleMs = Math.max(this.timeouts.diagSettleMs, setup?.diagnosticsSettleMs ?? 0);
    if (this.sup.caps.pullDiagnostics) {
      const start = this.clock.now();
      try {
        const once = async (): Promise<LspDiagnostic[] | undefined> => {
          const r = await this.request<{ kind?: string; items?: LspDiagnostic[] } | null>(
            "textDocument/diagnostic",
            { textDocument: { uri: input.uri } },
            signal,
          );
          return r?.kind === "full" && Array.isArray(r.items) ? r.items : undefined;
        };
        // The engine's lag check runs first: it may tell the server of disk edits it has
        // not seen yet, so the pull below already answers for them.
        const lagCheck = setup?.diagnosticsMayLag;
        const lag = lagCheck
          ? (await engineLag(lagCheck)) && this.timeouts.diagSettleMs > 0
          : false;
        const first = await once();
        if (first) {
          if (!lag) return { items: first, fresh: true, ms: this.clock.now() - start };
          const again = async () => {
            const next = await once();
            if (!next) throw new Error("pull diagnostics gave no full result");
            return next;
          };
          const r = await this.settle(first, true, again, settleMs, signal);
          return { items: r.items, fresh: r.settled, ms: this.clock.now() - start };
        }
      } catch (e) {
        fallBack(e, "pull diagnostics");
      }
    }
    const pull = setup?.pullDiagnostics;
    if (pull) {
      const start = this.clock.now();
      try {
        const once = () => pull(input);
        const [first, lag] = await Promise.all([once(), mayLag()]);
        const r = await this.settle(first, lag, once, settleMs, signal);
        // Still moving after the last round: show it, but with the stale note.
        return { items: r.items, fresh: r.settled, ms: this.clock.now() - start };
      } catch (e) {
        fallBack(e, "engine pull");
      }
    }
    return this.diag.wait(path, version, signal);
  }

  /** Pulls again every `ms` while the answer may lag, until two answers match. */
  private async settle(
    first: LspDiagnostic[],
    lag: boolean,
    once: () => Promise<LspDiagnostic[]>,
    ms: number,
    signal?: AbortSignal,
  ): Promise<{ items: LspDiagnostic[]; settled: boolean }> {
    let items = first;
    let settled = !lag;
    for (let i = 0; !settled && i < SETTLE_ROUNDS; i++) {
      await this.sleep(ms, signal);
      const next = await once();
      settled = JSON.stringify(next) === JSON.stringify(items);
      items = next;
    }
    return { items, settled };
  }

  /** Waits for readiness up to the provider's cap. Rejects with CancelledError on abort. */
  async waitReady(signal?: AbortSignal): Promise<ReadinessResult> {
    await this.sup.usable();
    const wait = this.readiness.waitReady(this.provider.readiness.capMs);
    if (!signal) return wait;
    if (signal.aborted) throw new CancelledError();
    return new Promise<ReadinessResult>((resolve, reject) => {
      const onAbort = () => reject(new CancelledError());
      signal.addEventListener("abort", onAbort, { once: true });
      wait.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  }

  /** `shutdown`, `exit`, wait, then SIGKILL. Safe to call twice. */
  shutdown(): Promise<void> {
    return this.sup.shutdown();
  }

  /** Readiness bookkeeping for a document just opened. */
  private afterOpen(path: string): void {
    const pull = this.pullReadiness;
    const client = this.sup.client;
    if (!pull) {
      this.readiness.noteOpen();
      return;
    }
    if (!client) return;
    const token = pull.beginPull();
    // A pull that never gets an answer must not keep the server busy for every later call.
    // At the cap it is cancelled too, so the request does not stay pending for good.
    const cap = new AbortController();
    const timer = this.clock.setTimeout(() => {
      pull.endPull(token);
      cap.abort();
    }, this.provider.readiness.capMs);
    const done = () => {
      this.clock.clearTimeout(timer);
      pull.endPull(token);
    };
    const ask = (retries: number): void => {
      client
        .request(
          "textDocument/diagnostic",
          { textDocument: { uri: this.runtime.toFileUri(path) } },
          cap.signal,
        )
        .then(done, (e: unknown) => {
          // "Busy, ask again" is not an answer yet (ServerCancelled, ContentModified).
          const busy = e instanceof LspError && (e.code === -32802 || e.code === -32801);
          if (busy && retries > 0 && client === this.sup.client) ask(retries - 1);
          else done();
        });
    };
    ask(PULL_RETRIES);
  }

  private chooseReadiness(setup: EngineSetup): void {
    if (setup.readiness === "pull-diagnostics" && this.sup.caps.pullDiagnostics) {
      this.pullReadiness = new PullReadiness(this.clock);
      this.readiness = this.pullReadiness;
    }
  }

  private sendDidOpen(path: string, doc: SyncedDoc): void {
    this.diag.noteChange(path);
    this.sup.notify("textDocument/didOpen", {
      textDocument: {
        uri: this.runtime.toFileUri(path),
        languageId: doc.languageId,
        version: doc.version,
        text: doc.text,
      },
    });
  }

  private sendDidChange(path: string, doc: SyncedDoc): void {
    this.diag.noteChange(path);
    this.sup.notify("textDocument/didChange", {
      textDocument: { uri: this.runtime.toFileUri(path), version: doc.version },
      contentChanges: [{ text: doc.text }],
    });
  }

  private sendDidClose(path: string): void {
    this.diag.drop(path);
    this.sup.notify("textDocument/didClose", {
      textDocument: { uri: this.runtime.toFileUri(path) },
    });
  }

  /** `$/progress` and `publishDiagnostics` of a new client. */
  private registerHandlers(client: LspClient, setup: EngineSetup): void {
    const requestTokens = new Set<string>();
    client.onNotification("$/progress", (params) => {
      const p = params as {
        token?: string | number;
        value?: { kind?: string; title?: string };
      } | null;
      const kind = p?.value?.kind;
      if (p?.token === undefined) return;
      // Progress of one request (an engine can name it by its title) says nothing about loading.
      const key = String(p.token);
      if (kind === "begin" && setup.ignoreProgress?.(p.value?.title)) requestTokens.add(key);
      if (requestTokens.has(key)) {
        if (kind === "end") requestTokens.delete(key);
        return;
      }
      if (kind === "begin" || kind === "report" || kind === "end") {
        this.readiness.onProgress(p.token, kind);
      }
    });
    client.onNotification("textDocument/publishDiagnostics", (params) => {
      const uri = (params as { uri?: string } | null)?.uri;
      if (!uri?.startsWith("file:")) return;
      let path: string;
      try {
        path = this.runtime.fromFileUri(uri);
      } catch {
        return;
      }
      // Compare by decoded path: servers escape "@" and friends their own way.
      if (!this.docs.has(path)) return;
      this.readiness.onDiagnostics();
      const p = params as { version?: unknown; diagnostics?: unknown };
      const v = typeof p.version === "number" ? p.version : undefined;
      // Newer than what we sent: a late publish from before a close and reopen.
      if (v !== undefined && v > (this.docs.version(path) ?? 0)) return;
      this.diag.publish(
        path,
        v,
        Array.isArray(p.diagnostics) ? (p.diagnostics as LspDiagnostic[]) : [],
      );
    });
  }

  private sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new CancelledError());
      const onAbort = () => {
        this.clock.clearTimeout(timer);
        reject(new CancelledError());
      };
      const timer = this.clock.setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }
}
