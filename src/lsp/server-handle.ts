import type { Logger } from "../logger";
import type {
  Engine,
  EngineContext,
  EngineSetup,
  FileMoveInput,
  LanguageProvider,
} from "../providers/types";
import type { Runtime } from "../runtime";
import type { ServerCaps } from "./caps";
import { CancelledError, RequestTimeoutError } from "./client";
import { DIAGNOSTICS_CAP_MS, DIAGNOSTICS_QUIET_MS, type DiagnosticsResult } from "./diagnostics";
import { DocumentStore, MAX_OPEN_DOCS, type SyncedDoc } from "./document-store";
import { type Clock, type ReadinessResult, type ReadinessTracker, systemClock } from "./readiness";
import { type DiagnosticsTimeouts, ServerDiagnostics } from "./server-diagnostics";
import { ServerReadiness } from "./server-readiness";
import {
  engineName,
  type ServerState,
  ServerSupervisor,
  type SupervisorTimeouts,
} from "./server-supervisor";

export { engineName } from "./server-supervisor";

export interface HandleTimeouts extends SupervisorTimeouts, DiagnosticsTimeouts {}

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
  /** Open-document limit of this server; default `MAX_OPEN_DOCS`. */
  maxDocs?: number;
  /** Called with the display name of each engine the start tries, in order. */
  onEngine?: (name: string) => void;
  /** The engines to try instead of `provider.engines` (a server with a purpose). */
  engines?: (ctx: EngineContext) => Promise<Engine[]>;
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
  /** Set while a server with a ready signal has not sent it: ms since it started. */
  importingMs?: number;
  /** True when `importingMs` passed the provider's import ceiling. */
  importStuck?: boolean;
}

/** One running language server: process, JSON-RPC client, readiness, open documents. */
export class ServerHandle {
  readonly root: string;
  readonly provider: LanguageProvider;
  /** Open documents this server keeps; an open past it closes the oldest. */
  readonly maxDocs: number;

  private readonly runtime: Runtime;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timeouts: HandleTimeouts;
  private readonly sup: ServerSupervisor;
  private readonly ready: ServerReadiness;
  private readonly docs: DocumentStore;
  private readonly diags: ServerDiagnostics;
  private beforeRun: Promise<number | undefined> | undefined;

  private constructor(deps: ServerHandleDeps) {
    this.root = deps.root;
    this.provider = deps.provider;
    this.maxDocs = deps.maxDocs ?? MAX_OPEN_DOCS;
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
        ...(deps.engines ? { engines: deps.engines } : {}),
      },
      {
        attach: (client, setup) => {
          this.ready.attach(client, setup);
          this.diags.attach(client);
        },
        reset: () => {
          this.ready.reset();
          this.diags.clear();
        },
        switched: (setup, caps) => this.ready.choose(setup, caps, true),
        restarted: () => {
          for (const [path, doc] of this.docs.entries()) {
            this.sendDidOpen(path, doc);
            this.ready.opened(path);
          }
        },
      },
    );
    this.ready = new ServerReadiness({
      clock: this.clock,
      quietMs: deps.provider.readiness.quietMs,
      capMs: deps.provider.readiness.capMs,
      toFileUri: (path) => this.runtime.toFileUri(path),
      server: this.sup,
    });
    this.docs = new DocumentStore(
      this.runtime,
      {
        open: (path, doc, borrowed) => {
          this.sendDidOpen(path, doc);
          // A borrowed file is in a project the server already loaded (its symbols are asked
          // for a place the server returned), and it is closed right after: no open grace.
          if (!borrowed) this.ready.opened(path);
        },
        change: (path, doc) => this.sendDidChange(path, doc),
        close: (path) => this.sendDidClose(path),
      },
      { gate: () => this.sup.usable(), max: this.maxDocs },
    );
    this.diags = new ServerDiagnostics({
      clock: this.clock,
      logger: this.logger,
      providerId: this.provider.id,
      runtime: this.runtime,
      timeouts: this.timeouts,
      server: this.sup,
      docs: this.docs,
      onOpenDocPublish: () => this.ready.onDiagnostics(),
    });
  }

  /** Spawns the server and runs the initialize handshake. Throws if that fails. */
  static async start(deps: ServerHandleDeps): Promise<ServerHandle> {
    const handle = new ServerHandle(deps);
    await handle.sup.start(deps.signal);
    try {
      handle.ready.choose(handle.sup.setup as EngineSetup, handle.sup.caps);
    } catch (e) {
      // The process runs already and nobody else holds this handle.
      await handle.shutdown().catch(() => {});
      throw e;
    }
    return handle;
  }

  /** The engine's readiness strategy; chosen after the first `initialize`. */
  get readiness(): ReadinessTracker {
    return this.ready.tracker;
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

  /** Display name of the engine; "" before one started. */
  get engineName(): string {
    const engine = this.sup.engine;
    return engine ? engineName(engine) : "";
  }

  /**
   * Ms since the server started (or restarted) while its engine's ready signal has not come;
   * undefined for a ready server or an engine with no signal.
   */
  importingMs(): number | undefined {
    if (!this.ready.signalled || this.ready.tracker.isReady()) return undefined;
    return Math.max(0, this.clock.now() - this.ready.tracker.busySince());
  }

  /** True when the import runs longer than the provider's import ceiling. */
  get importStuck(): boolean {
    const ms = this.importingMs();
    const ceiling = this.provider.readiness.importCeilingMs;
    return ms !== undefined && ceiling !== undefined && ms >= ceiling;
  }

  /** Read-only view for `groot_status`. */
  statusInfo(): ServerStatusInfo {
    const { state, engine, setup } = this.sup;
    const importingMs = state === "running" ? this.importingMs() : undefined;
    return {
      state,
      ready: this.ready.tracker.isReady(),
      busySince: this.ready.tracker.busySince(),
      openDocs: this.docs.paths().length,
      // A dead process's pid may be reused by another process: no RSS then.
      pid: state === "running" ? this.sup.pid : undefined,
      engine: engine ? engineName(engine) : "",
      ...(setup?.statusDetail ? { detail: setup.statusDetail } : {}),
      ...(importingMs !== undefined ? { importingMs, importStuck: this.importStuck } : {}),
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

  /** See `EngineSetup.workspaceSymbolCap`. */
  get workspaceSymbolCap(): number | undefined {
    return this.sup.setup?.workspaceSymbolCap;
  }

  /** See `EngineSetup.workspaceSymbolPerProject`. */
  get workspaceSymbolPerProject(): boolean {
    return this.sup.setup?.workspaceSymbolPerProject === true;
  }

  /** See `EngineSetup.workspaceSymbolQueryProjects`. */
  get workspaceSymbolQueryProjects(): boolean {
    return this.sup.setup?.workspaceSymbolQueryProjects === true;
  }

  /**
   * Label and text of a non-file URI through the engine (see `EngineSetup.externalSource`);
   * undefined when the engine cannot read it or the read fails.
   */
  async externalSource(
    uri: string,
    signal?: AbortSignal,
  ): Promise<{ label: string; text: string } | undefined> {
    const read = this.sup.setup?.externalSource;
    if (!read) return undefined;
    try {
      return await read(uri, (m, p) => this.request(m, p, signal));
    } catch (e) {
      if (e instanceof CancelledError || signal?.aborted) throw e;
      this.logger.debug(`[lsp:${this.provider.id}] external source failed for ${uri}: ${e}`);
      return undefined;
    }
  }

  /** A hover text after the engine's `EngineSetup.cleanHover`, if any. */
  cleanHover(text: string): string {
    const clean = this.sup.setup?.cleanHover;
    return clean ? clean(text) : text;
  }

  /** See `EngineSetup.fileRenames`. */
  get fileRenames(): boolean {
    return this.sup.setup?.fileRenames === true;
  }

  /** See `EngineSetup.checkFileMove`: a refusal reason, or undefined. */
  checkFileMove(input: FileMoveInput): Promise<string | undefined> {
    const check = this.sup.setup?.checkFileMove;
    return check ? check(input) : Promise.resolve(undefined);
  }

  /** True when the engine names edits unrelated to a file move (`unrelatedMoveEdit`). */
  get hasUnrelatedMoveEdit(): boolean {
    return this.sup.setup?.unrelatedMoveEdit !== undefined;
  }

  /** See `EngineSetup.unrelatedMoveEdit`. */
  unrelatedMoveEdit(edit: { path: string; oldText: string; newText: string }): boolean {
    return this.sup.setup?.unrelatedMoveEdit?.(edit) === true;
  }

  /** See `EngineSetup.implementationFromUseSites`. */
  get implementationFromUseSites(): boolean {
    return this.sup.setup?.implementationFromUseSites === true;
  }

  /**
   * The engine's step before a call (see `EngineSetup.beforeCall`); calls that overlap share
   * one run. A failing step is logged, not thrown: the call goes on without it. Gives the file
   * cap the step hit (a number result), for the answer's note.
   */
  beforeCall(): Promise<number | undefined> {
    const step = this.sup.setup?.beforeCall;
    if (!step) return Promise.resolve(undefined);
    this.beforeRun ??= (async () => {
      try {
        await this.sup.usable();
        const r = await step({
          notify: (m, p) => this.notify(m, p),
          isOpen: (p) => this.isOpen(p),
        });
        return typeof r === "number" ? r : undefined;
      } catch (e) {
        this.logger.warn(`[lsp:${this.provider.id}] before-call step failed: ${e}`);
        return undefined;
      } finally {
        this.beforeRun = undefined;
      }
    })();
    return this.beforeRun;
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

  /**
   * `sync` for a look at one file, closed again by `release` when it was not open (see
   * `DocumentStore.borrow`): no open document is closed for it, and no readiness wait follows.
   */
  async borrow(path: string): Promise<{ doc: SyncedDoc; release(): Promise<void> }> {
    await this.sup.usable();
    return this.docs.borrow(path, this.provider.languageIdFor(path) ?? this.provider.id);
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
    return this.diags.read(path, version, signal);
  }

  /**
   * Waits for readiness up to the provider's cap, and never past the import ceiling while the
   * ready signal is missing. Rejects with CancelledError on abort.
   */
  async waitReady(signal?: AbortSignal): Promise<ReadinessResult> {
    await this.sup.usable();
    const ms = this.importingMs();
    const ceiling = this.provider.readiness.importCeilingMs;
    if (ms === undefined || ceiling === undefined) return this.ready.wait(signal);
    const { capMs } = this.provider.readiness;
    const cut = Math.max(0, ceiling - ms);
    if (cut >= capMs) return this.ready.wait(signal);
    let r = await this.ready.wait(signal, cut);
    // A timer can fire before the clock reaches the ceiling (timer ticks are whole ms, the clock
    // is fractional): wait out the rest, so a wait cut at the ceiling ends stuck. Round the rest
    // up to a whole ms: a sub-ms wait would fire early again. Each pass advances the clock, so the
    // loop ends. A restart during the wait leaves a
    // long rest: no wait.
    while (!r.ready) {
      const rest = ceiling - (this.importingMs() ?? ceiling);
      if (rest <= 0 || rest > 20) break;
      r = await this.ready.wait(signal, Math.ceil(rest));
    }
    return r;
  }

  /** `shutdown`, `exit`, wait, then SIGKILL. Safe to call twice. */
  shutdown(): Promise<void> {
    return this.sup.shutdown();
  }

  private sendDidOpen(path: string, doc: SyncedDoc): void {
    this.diags.noteChange(path);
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
    this.diags.noteChange(path);
    this.sup.notify("textDocument/didChange", {
      textDocument: { uri: this.runtime.toFileUri(path), version: doc.version },
      contentChanges: [{ text: doc.text }],
    });
  }

  private sendDidClose(path: string): void {
    this.diags.drop(path);
    this.sup.notify("textDocument/didClose", {
      textDocument: { uri: this.runtime.toFileUri(path) },
    });
  }
}
