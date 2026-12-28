import type { Logger } from "../logger";
import type { Engine, EngineContext, EngineSetup, LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import type { ServerCaps } from "./caps";
import { CancelledError, LspError, RequestTimeoutError } from "./client";
import { DIAGNOSTICS_CAP_MS, DIAGNOSTICS_QUIET_MS, type DiagnosticsResult } from "./diagnostics";
import { DocumentStore, type SyncedDoc } from "./document-store";
import { type Clock, type ReadinessResult, type ReadinessTracker, systemClock } from "./readiness";
import { type DiagnosticsTimeouts, ServerDiagnostics } from "./server-diagnostics";
import { ServerReadiness } from "./server-readiness";
import {
  engineName,
  type ServerState,
  ServerSupervisor,
  type SupervisorTimeouts,
} from "./server-supervisor";

export interface HandleTimeouts extends SupervisorTimeouts, DiagnosticsTimeouts {}

export const DEFAULT_TIMEOUTS: HandleTimeouts = {
  // The answer is printed and the files are written before a server is stopped, so a slow polite
  // stop only costs time; past these the server is killed, and the `tsserver` children of
  // `typescript-language-server` end with it. Measured: `shutdown` is answered in 5-50 ms; tsgo
  // took 1.02 s in about 1 of 55 runs.
  shutdownMs: 250,
  exitMs: 350,
  initMs: 30_000,
  diagQuietMs: DIAGNOSTICS_QUIET_MS,
  diagCapMs: DIAGNOSTICS_CAP_MS,
  // Measured on hono (433 TS files): the slowest request (cold references or prepareRename
  // on `Context`) took 1.9 s. A call that waits longer is stuck. 40 s plus the 15 s
  // readiness cap stays under a minute, so the agent gets this error before the time limit of
  // its own shell.
  requestMs: 40_000,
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
  /** Open-document limit of this server. */
  maxDocs: number;
  /** The engines to try instead of `provider.engines` (a server with a purpose). */
  engines?: (ctx: EngineContext) => Promise<Engine[]>;
}

/** One running language server: process, JSON-RPC client, readiness, open documents. */
export class ServerHandle {
  readonly root: string;
  readonly provider: LanguageProvider;
  /** Open documents this server keeps; an open past it closes the oldest. */
  readonly maxDocs: number;
  /** Wall-clock ms (as file times) before the server was started: it read every file after it. */
  readonly startedAt = Date.now();

  private readonly runtime: Runtime;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timeouts: HandleTimeouts;
  private readonly sup: ServerSupervisor;
  private readonly ready: ServerReadiness;
  private readonly docs: DocumentStore;
  private readonly diags: ServerDiagnostics;
  /** Documents that the engine opened beside the files (see `EngineSetup.beforeOpen`). */
  private readonly beside = new Map<string, SyncedDoc>();

  private constructor(deps: ServerHandleDeps) {
    this.root = deps.root;
    this.provider = deps.provider;
    this.maxDocs = deps.maxDocs;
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
        ...(deps.engines ? { engines: deps.engines } : {}),
      },
      {
        attach: (client) => {
          this.ready.attach(client);
          this.diags.attach(client);
        },
        reset: () => {
          this.ready.reset();
          this.diags.clear();
        },
        switched: async (setup, caps) => {
          this.beside.clear();
          this.ready.choose(setup, caps, true);
          for (const path of this.docs.paths()) await this.runBeforeOpen(setup, path);
        },
        restarted: () => {
          for (const [path, doc] of this.beside) this.sendDidOpen(path, doc);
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

  /** The engine's readiness strategy; chosen after the first `initialize`. For tests. */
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

  /** How often the running server was switched to another engine. */
  get switches(): number {
    return this.sup.switches;
  }

  /** The process of the server, for tests that kill it. */
  get pid(): number | undefined {
    return this.sup.pid;
  }

  /** For tests of a crash and a restart. */
  get status(): ServerState {
    return this.sup.state;
  }

  /** Last stderr lines, oldest first; for tests. */
  lastStderr(n?: number): string[] {
    return this.sup.lastStderr(n);
  }

  /** Display name of the engine; "" before one started. */
  get engineName(): string {
    const engine = this.sup.engine;
    return engine ? engineName(engine) : "";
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

  /** See `EngineSetup.readBeside`. */
  async readBeside(path: string): Promise<boolean> {
    return (await this.sup.setup?.readBeside?.(path)) === true;
  }

  /** See `EngineSetup.partlyRead`; asked with the text that the server has. */
  async partlyRead(path: string, signal?: AbortSignal): Promise<string | undefined> {
    const doc = this.docs.peek(path);
    if (!doc) return undefined;
    const request = (method: string, params: unknown) =>
      this.request(method, params, signal).catch((e: unknown) => {
        // An error answer is no answer: the import then counts as not found.
        if (e instanceof LspError) return null;
        throw e;
      });
    const uri = this.runtime.toFileUri(path);
    return this.sup.setup?.partlyRead?.({ request, path, uri }, doc.text);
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
    await this.prepareOpen(path);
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

  /**
   * Runs `body` with the files open at the given texts instead of what is on disk (see
   * `DocumentStore.withTexts`); `show` gives the server other texts for them.
   */
  async withTexts<T>(
    texts: ReadonlyMap<string, string>,
    body: (show: (texts: ReadonlyMap<string, string>) => void) => Promise<T>,
  ): Promise<T> {
    for (const path of texts.keys()) await this.prepareOpen(path);
    const docs = new Map(
      [...texts].map(([path, text]) => [
        path,
        { languageId: this.provider.languageIdFor(path) ?? this.provider.id, text },
      ]),
    );
    return this.docs.withTexts(docs, body);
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

  /** Waits for readiness up to the provider's cap. Rejects with CancelledError on abort. */
  async waitReady(signal?: AbortSignal): Promise<ReadinessResult> {
    await this.sup.usable();
    return this.ready.wait(signal);
  }

  /** `shutdown`, `exit`, wait, then SIGKILL. Safe to call twice. */
  shutdown(): Promise<void> {
    return this.sup.shutdown();
  }

  /** SIGKILL now, no polite shutdown. Safe to call twice, and after `shutdown`. */
  kill(): Promise<void> {
    return this.sup.kill();
  }

  /** Waits for a usable server and has its engine prepare the file, again after a switch. */
  private async prepareOpen(path: string): Promise<void> {
    let setup: EngineSetup | undefined;
    do {
      await this.sup.usable();
      setup = this.sup.setup;
      if (setup) await this.runBeforeOpen(setup, path);
    } while (this.sup.setup !== setup);
  }

  private async runBeforeOpen(setup: EngineSetup, path: string): Promise<void> {
    await setup.beforeOpen?.(path, {
      show: (file, languageId, text) => {
        // The server was switched meanwhile: the new engine prepares the file itself.
        if (this.sup.setup !== setup) return;
        const known = this.beside.get(file);
        if (known?.text === text) return;
        const doc = { languageId, version: (known?.version ?? 0) + 1, text, bom: false };
        this.beside.set(file, doc);
        // The end of the restart opens all of them.
        if (this.sup.state === "restarting") return;
        if (known) this.sendDidChange(file, doc);
        else this.sendDidOpen(file, doc);
      },
    });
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
