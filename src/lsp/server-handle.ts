import type { Logger } from "../logger";
import type {
  DiagnosticsPullInput,
  Engine,
  EngineSetup,
  LanguageProvider,
} from "../providers/types";
import type { Runtime, SpawnedProcess } from "../runtime";
import { parseCapabilities, type ServerCaps } from "./caps";
import { CancelledError, LspClient, LspError, RequestTimeoutError } from "./client";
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

export interface HandleTimeouts {
  /** Wait for the `shutdown` reply. */
  shutdownMs: number;
  /** Total time from the start of shutdown until SIGKILL. */
  exitMs: number;
  /** Wait for the `initialize` reply. */
  initMs: number;
  /** Diagnostics: quiet time after the first fresh publish, and the wait cap. */
  diagQuietMs: number;
  diagCapMs: number;
  /**
   * Engine pull: when the engine says the answer may still change (`diagnosticsMayLag`),
   * wait this long and pull again until two answers match. 0 turns the re-pull off.
   */
  diagSettleMs: number;
  /**
   * One LSP request (references, rename, hover ...) without an answer: after this long it is
   * cancelled and fails with a `RequestTimeoutError`. Starts when the request is sent, so
   * readiness waits and a server start are not counted. An engine may set its own
   * (`requestMs`). 0 turns the timeout off.
   */
  requestMs: number;
  /**
   * A crash counts as "the second one" only if the previous crash was less than this long
   * ago. The A5 rule (restart once, fail on the second crash) is read as two crashes close
   * together: a server that ran healthy for this long may be restarted again. 0 turns the
   * reset off (the old behavior: two crashes in one session are final). A crash loop still
   * stops at the second crash.
   */
  crashResetMs: number;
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

type State = "starting" | "running" | "restarting" | "failed" | "stopped";

const STDERR_KEEP = 50;
const STDERR_SHOWN = 10;
const MAX_PARTIAL_LINE = 8192;

/** Display name of an engine for status and logs. */
export function engineName(engine: Engine): string {
  return engine.name ?? engine.id;
}

function firstLine(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.split("\n", 1)[0] ?? msg;
}

const CLIENT_CAPABILITIES = {
  general: { positionEncodings: ["utf-16"] },
  workspace: {
    workspaceFolders: true,
    configuration: true,
    applyEdit: true,
    didChangeConfiguration: {},
  },
  window: { workDoneProgress: true },
  textDocument: {
    synchronization: { didSave: false, dynamicRegistration: false },
    definition: { linkSupport: false },
    typeDefinition: { linkSupport: false },
    implementation: { linkSupport: false },
    callHierarchy: {},
    references: {},
    rename: { prepareSupport: true },
    hover: { contentFormat: ["markdown", "plaintext"] },
    documentSymbol: { hierarchicalDocumentSymbolSupport: true },
    publishDiagnostics: { versionSupport: true },
  },
};

export interface ServerStatusInfo {
  state: State;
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
  private readonly startFile: string | undefined;
  readonly provider: LanguageProvider;
  /** The engine's readiness strategy; chosen after the first `initialize`. */
  readiness: ReadinessTracker;
  caps: ServerCaps = parseCapabilities(null);

  private readonly runtime: Runtime;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timeouts: HandleTimeouts;
  private state: State = "starting";
  private failure = "";
  /** Set once a call got the failure error (from `request` or the `usable` gate). */
  private failureShown = false;
  /** Clock time of the last spawn (first start or restart). */
  private launchAt = 0;
  private restarts = 0;
  /** Clock time of the last crash that was not during start. */
  private lastCrashAt = 0;
  private restartPromise: Promise<void> = Promise.resolve();
  private setup: EngineSetup | undefined;
  /** The engine that runs (or is being tried during start). */
  private engine: Engine | undefined;
  /** True while a start attempt fails over to another engine if it fails. */
  private fallbackLeft = false;
  /** Set when the engine uses the pull-diagnostics readiness strategy. */
  private pullReadiness: PullReadiness | undefined;
  private readonly onEngine: ((name: string) => void) | undefined;
  private proc: SpawnedProcess | undefined;
  private client: LspClient | undefined;
  private procExited: Promise<void> = Promise.resolve();
  private stopping = false;
  private stopPromise: Promise<void> | undefined;
  private readonly docs: DocumentStore;
  private readonly diag: DiagnosticsCache;
  private readonly stderrTail: string[] = [];

  private constructor(deps: ServerHandleDeps) {
    this.root = deps.root;
    this.startFile = deps.startFile;
    this.provider = deps.provider;
    this.runtime = deps.runtime;
    this.logger = deps.logger;
    this.clock = deps.clock ?? systemClock;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...deps.timeouts };
    this.onEngine = deps.onEngine;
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
      { gate: () => this.usable() },
    );
  }

  /** Spawns the server and runs the initialize handshake. Throws if that fails. */
  static async start(deps: ServerHandleDeps): Promise<ServerHandle> {
    const handle = new ServerHandle(deps);
    const { signal } = deps;
    const onAbort = () => void handle.killNow();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await handle.startEngines(signal);
    } catch (e) {
      handle.state = "failed";
      await handle.killNow();
      throw handle.withStderr(e);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
    handle.state = "running";
    return handle;
  }

  /** Id of the engine that serves this root, once one has started. */
  get engineId(): string | undefined {
    return this.engine?.id;
  }

  get pid(): number | undefined {
    return this.proc?.pid;
  }

  get status(): State {
    return this.state;
  }

  /** The error text of a failed server (with the last stderr lines); "" if it did not fail. */
  get failureMessage(): string {
    return this.failure;
  }

  /** Clock time when the current (or last) server process was spawned. */
  get launchedAt(): number {
    return this.launchAt;
  }

  /** True once a call of this handle got the failure error. */
  get failureReported(): boolean {
    return this.failureShown;
  }

  /** Last stderr lines, oldest first. */
  lastStderr(n = STDERR_SHOWN): string[] {
    return this.stderrTail.slice(-n);
  }

  /** Read-only view for `groot_status`. */
  statusInfo(): ServerStatusInfo {
    return {
      state: this.state,
      ready: this.readiness.isReady(),
      busySince: this.readiness.busySince(),
      openDocs: this.docs.paths().length,
      // A dead process's pid may be reused by another process: no RSS then.
      pid: this.state === "running" ? this.proc?.pid : undefined,
      engine: this.engine ? engineName(this.engine) : "",
      ...(this.setup?.statusDetail ? { detail: this.setup.statusDetail } : {}),
    };
  }

  /** See `EngineSetup.callHierarchyPerProject`. */
  get callHierarchyPerProject(): boolean {
    return this.setup?.callHierarchyPerProject === true;
  }

  /** `workspace/symbol`, through the engine's own search when it has one (see `EngineSetup`). */
  async workspaceSymbols(query: string, signal?: AbortSignal): Promise<unknown> {
    const own = this.setup?.workspaceSymbols;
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
    return this.setup?.workspaceSymbolPerProject === true;
  }

  /** See `EngineSetup.implementationFromUseSites`. */
  get implementationFromUseSites(): boolean {
    return this.setup?.implementationFromUseSites === true;
  }

  openPaths(): string[] {
    return this.docs.paths();
  }

  isOpen(path: string): boolean {
    return this.docs.has(path);
  }

  async request<T = unknown>(method: string, params?: unknown, signal?: AbortSignal): Promise<T> {
    await this.usable();
    const ms = this.setup?.requestMs ?? this.timeouts.requestMs;
    // Our own abort drives the cancel: the client sends `$/cancelRequest` and rejects.
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal?.aborted) ac.abort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    let timedOut = false;
    const timer =
      ms > 0
        ? this.clock.setTimeout(() => {
            timedOut = true;
            ac.abort();
          }, ms)
        : undefined;
    try {
      return await (this.client as LspClient).request<T>(method, params, ac.signal);
    } catch (e) {
      if (timedOut && e instanceof CancelledError && !signal?.aborted) {
        throw new RequestTimeoutError(method, ms);
      }
      // A call's request got the failure (pending at the crash). groot's own requests
      // (a restart's initialize, a readiness pull) do not count.
      if (this.state === "failed" && e instanceof Error && e.message === this.failure) {
        this.failureShown = true;
      }
      throw e;
    } finally {
      if (timer !== undefined) this.clock.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  notify(method: string, params?: unknown): void {
    this.client?.notify(method, params);
  }

  /**
   * Brings the server in line with the disk (see `DocumentStore`): `didOpen` for a new
   * file, a full-text `didChange` for a changed one, `didClose` for a deleted one.
   * Returns the text and version the server now has.
   */
  async sync(path: string): Promise<SyncedDoc> {
    await this.usable();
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
    await this.usable();
    const version = this.docs.version(path);
    if (version === undefined) throw new Error("document is not open");
    const client = this.client;
    // Fall back to push only when the server answered; a crash or a shutdown is the error.
    const fallBack = (e: unknown, what: string): void => {
      // A timeout is the answer too: a push wait after it would hide it.
      const stop = e instanceof CancelledError || e instanceof RequestTimeoutError;
      if (stop || client !== this.client || this.state !== "running") throw e;
      this.logger.debug(`[lsp:${this.provider.id}] ${what} failed, using push: ${e}`);
    };
    const setup = this.setup;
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
    if (this.caps.pullDiagnostics) {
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
    await this.usable();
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
    this.stopPromise ??= this.doShutdown();
    return this.stopPromise;
  }

  private async doShutdown(): Promise<void> {
    this.stopping = true;
    await this.restartPromise.catch(() => {});
    const wasRunning = this.state === "running";
    this.state = "stopped";
    const proc = this.proc;
    const client = this.client;
    if (!proc || !client) return;
    const started = this.clock.now();
    if (wasRunning) {
      await this.race(
        client.request("shutdown").catch(() => {}),
        this.timeouts.shutdownMs,
      );
      client.notify("exit");
    }
    const left = Math.max(this.timeouts.exitMs - (this.clock.now() - started), 100);
    const exited = await this.race(
      this.procExited.then(() => true),
      left,
    );
    if (!exited) {
      this.logger.info(`[lsp:${this.provider.id}] did not exit in time, killing`);
      proc.kill("SIGKILL");
      await this.race(this.procExited, 1000);
    }
    client.close();
  }

  private async killNow(): Promise<void> {
    this.stopping = true;
    this.proc?.kill("SIGKILL");
    this.client?.close();
    await this.race(this.procExited, 1000);
  }

  private async usable(): Promise<void> {
    while (this.state === "restarting") await this.restartPromise;
    if (this.state === "failed") {
      this.failureShown = true;
      throw new Error(this.failure);
    }
    if (this.state === "stopped") throw new Error(`${this.provider.id} server is shut down`);
  }

  /** Readiness bookkeeping for a document just opened. */
  private afterOpen(path: string): void {
    const pull = this.pullReadiness;
    const client = this.client;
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
          if (busy && retries > 0 && client === this.client) ask(retries - 1);
          else done();
        });
    };
    ask(PULL_RETRIES);
  }

  /**
   * Tries the provider's engines in order. A failed start with an engine left logs one
   * warning, stops the process and tries the next engine.
   */
  private async startEngines(signal?: AbortSignal): Promise<void> {
    const { provider, runtime, logger, root, startFile } = this;
    const ctx = { root, runtime, logger, ...(startFile ? { startFile } : {}) };
    const engines = await provider.engines(ctx);
    if (engines.length === 0) throw new Error(`${provider.id}: no engine to start`);
    for (let i = 0; i < engines.length; i++) {
      const engine = engines[i] as Engine;
      const next = engines[i + 1];
      this.engine = engine;
      this.fallbackLeft = next !== undefined;
      this.onEngine?.(engineName(engine));
      try {
        if (signal?.aborted) throw new Error("groot is shutting down");
        this.setup = await engine.prepare(ctx);
        await this.launch(signal);
        this.fallbackLeft = false;
        this.chooseReadiness(this.setup);
        return;
      } catch (e) {
        if (!next || signal?.aborted) throw e;
        const last = this.lastStderr(1)[0];
        const reason = last ? `${firstLine(e)} (${last})` : firstLine(e);
        logger.warn(
          `[lsp:${provider.id}] ${engineName(engine)} could not start: ${reason}; using ${engineName(next)}`,
        );
        await this.discardAttempt();
      }
    }
  }

  private chooseReadiness(setup: EngineSetup): void {
    if (setup.readiness === "pull-diagnostics" && this.caps.pullDiagnostics) {
      this.pullReadiness = new PullReadiness(this.clock);
      this.readiness = this.pullReadiness;
    }
  }

  /** Stops a failed start attempt so the next engine starts clean. */
  private async discardAttempt(): Promise<void> {
    const proc = this.proc;
    const client = this.client;
    const exited = this.procExited;
    // Unset first: the exit of this process is not a crash of the server.
    this.proc = undefined;
    this.client = undefined;
    proc?.kill("SIGKILL");
    client?.close();
    await this.race(exited, 1000);
    this.procExited = Promise.resolve();
    this.setup = undefined;
    this.caps = parseCapabilities(null);
    this.stderrTail.length = 0;
    // Progress or pushes of the failed server must not count for the next one.
    this.readiness.reset();
    this.diag.clear();
  }

  private sendDidOpen(path: string, doc: SyncedDoc): void {
    this.diag.noteChange(path);
    this.client?.notify("textDocument/didOpen", {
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
    this.client?.notify("textDocument/didChange", {
      textDocument: { uri: this.runtime.toFileUri(path), version: doc.version },
      contentChanges: [{ text: doc.text }],
    });
  }

  private sendDidClose(path: string): void {
    this.diag.drop(path);
    this.client?.notify("textDocument/didClose", {
      textDocument: { uri: this.runtime.toFileUri(path) },
    });
  }

  private async launch(signal?: AbortSignal): Promise<void> {
    const { provider, runtime, logger, root } = this;
    if (signal?.aborted) throw new Error("groot is shutting down");
    const setup = this.setup;
    if (!setup) throw new Error(`${provider.id}: no engine prepared`);
    this.launchAt = this.clock.now();
    const proc = runtime.spawn(setup.command, setup.args, {
      cwd: root,
      ...(setup.env ? { env: setup.env } : {}),
    });
    this.proc = proc;
    this.stderrTail.length = 0;
    this.readStderr(proc);
    this.procExited = new Promise<void>((resolve) => {
      proc.onExit((code, signal) => {
        resolve();
        this.onProcessExit(proc, code, signal);
      });
    });

    const client = new LspClient(
      { write: (b) => proc.write(b), onData: (cb) => proc.onStdout(cb) },
      (e) => logger.error(`[lsp:${provider.id}] protocol error: ${e.message}`),
    );
    this.client = client;
    this.registerHandlers(client, setup);

    const rootUri = runtime.toFileUri(root);
    const init = await this.race(
      client.request("initialize", {
        processId: runtime.pid,
        clientInfo: { name: "groot-mcp" },
        rootUri,
        workspaceFolders: [{ uri: rootUri, name: "root" }],
        capabilities: CLIENT_CAPABILITIES,
        initializationOptions: setup.initializationOptions,
      }),
      this.timeouts.initMs,
      () => {
        throw new Error(`${provider.id} server did not answer initialize in time`);
      },
    );
    this.caps = parseCapabilities(init);
    client.notify("initialized", {});
  }

  private registerHandlers(client: LspClient, setup: EngineSetup): void {
    const id = this.provider.id;
    client.onRequest("window/workDoneProgress/create", () => null);
    client.onRequest("client/registerCapability", () => null);
    client.onRequest("client/unregisterCapability", () => null);
    client.onRequest("workspace/workspaceFolders", () => [
      { uri: this.runtime.toFileUri(this.root), name: "root" },
    ]);
    client.onRequest("workspace/configuration", (params) => {
      const items = (params as { items?: { section?: string }[] } | null)?.items ?? [];
      return items.map((i) => setup.configuration(i.section));
    });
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
    client.onNotification("window/logMessage", (params) => {
      const m = (params as { message?: string } | null)?.message;
      if (m) this.logger.debug(`[lsp:${id}] log: ${m}`);
    });
    client.onOtherNotification((method, params) => setup.onNotification?.(method, params));
  }

  private readStderr(proc: SpawnedProcess): void {
    const decoder = new TextDecoder();
    let partial = "";
    const push = (line: string) => {
      if (line === "") return;
      // A discarded start attempt may still write; its lines are not the next server's.
      if (proc === this.proc) {
        this.stderrTail.push(line);
        if (this.stderrTail.length > STDERR_KEEP) this.stderrTail.shift();
      }
      this.logger.info(`[lsp:${this.provider.id}] ${line}`);
    };
    proc.onStderr((chunk) => {
      partial += decoder.decode(chunk, { stream: true });
      let nl = partial.indexOf("\n");
      while (nl >= 0) {
        push(partial.slice(0, nl).replace(/\r$/, ""));
        partial = partial.slice(nl + 1);
        nl = partial.indexOf("\n");
      }
      if (partial.length > MAX_PARTIAL_LINE) {
        push(partial);
        partial = "";
      }
    });
    proc.onExit(() => push(partial));
  }

  private onProcessExit(proc: SpawnedProcess, code: number | null, signal: string | null): void {
    if (proc !== this.proc || this.stopping || this.state === "failed") return;
    const id = this.provider.id;
    const line = `[lsp:${id}] exited unexpectedly (code ${code ?? "?"}, signal ${signal ?? "-"})`;
    // A start with another engine left logs one warning for the whole fallback instead.
    if (this.state === "starting" && this.fallbackLeft) this.logger.debug(line);
    else this.logger.error(line);
    if (this.state === "starting") {
      this.client?.failPending(new Error(`${id} server exited during start`));
      return;
    }
    const now = this.clock.now();
    const { crashResetMs } = this.timeouts;
    if (this.restarts > 0 && crashResetMs > 0 && now - this.lastCrashAt >= crashResetMs) {
      this.restarts = 0;
    }
    this.lastCrashAt = now;
    if (this.restarts >= 1) {
      this.fail(`${id} server crashed twice:`, `${id} server crashed twice`);
      return;
    }
    this.restarts++;
    this.state = "restarting";
    this.client?.failPending(new Error(`${id} server crashed and was restarted — retry`));
    this.client?.close();
    this.restartPromise = this.restart();
  }

  private async restart(): Promise<void> {
    this.logger.info(`[lsp:${this.provider.id}] restarting`);
    this.readiness.reset();
    this.diag.clear();
    try {
      await this.launch();
      for (const [path, doc] of this.docs.entries()) {
        this.sendDidOpen(path, doc);
        this.afterOpen(path);
      }
      if (!this.stopping) this.state = "running";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.fail(`${this.provider.id} server could not restart: ${msg}`, msg);
      // A server that hangs in initialize must not keep running.
      this.proc?.kill("SIGKILL");
    }
  }

  private fail(headline: string, logText: string): void {
    if (this.state === "failed") return;
    this.state = "failed";
    const lines = this.lastStderr();
    this.failure = lines.length > 0 ? `${headline}\n${lines.join("\n")}` : headline;
    this.logger.error(`[lsp:${this.provider.id}] ${logText}; the server stays down`);
    this.client?.failPending(new Error(this.failure));
    this.client?.close(new Error(this.failure));
  }

  private withStderr(e: unknown): Error {
    const msg = e instanceof Error ? e.message : String(e);
    const lines = this.lastStderr();
    return new Error(lines.length > 0 ? `${msg}\n${lines.join("\n")}` : msg);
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

  /** Resolves with the value, or with `onTimeout()`/false after `ms`. */
  private race<T>(p: Promise<T>, ms: number, onTimeout?: () => never): Promise<T | false> {
    return new Promise((resolve, reject) => {
      const timer = this.clock.setTimeout(() => {
        try {
          resolve(onTimeout ? onTimeout() : false);
        } catch (e) {
          reject(e);
        }
      }, ms);
      p.then(
        (v) => {
          this.clock.clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          this.clock.clearTimeout(timer);
          reject(e);
        },
      );
    });
  }
}
