import type { Logger } from "../logger";
import type { DiagnosticsPullInput, EngineSetup, LanguageProvider } from "../providers/types";
import type { Runtime, SpawnedProcess } from "../runtime";
import { parseCapabilities, type ServerCaps } from "./caps";
import { CancelledError, LspClient } from "./client";
import {
  DIAGNOSTICS_CAP_MS,
  DIAGNOSTICS_QUIET_MS,
  DiagnosticsCache,
  type DiagnosticsResult,
  type LspDiagnostic,
} from "./diagnostics";
import { DocumentStore, type SyncedDoc } from "./document-store";
import { type Clock, Readiness, type ReadinessResult, systemClock } from "./readiness";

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
}

export const DEFAULT_TIMEOUTS: HandleTimeouts = {
  shutdownMs: 2000,
  exitMs: 3000,
  initMs: 30_000,
  diagQuietMs: DIAGNOSTICS_QUIET_MS,
  diagCapMs: DIAGNOSTICS_CAP_MS,
  diagSettleMs: 120,
};
const SETTLE_ROUNDS = 3;

export interface ServerHandleDeps {
  runtime: Runtime;
  logger: Logger;
  provider: LanguageProvider;
  /** Realpath of the workspace root. */
  root: string;
  clock?: Clock;
  timeouts?: Partial<HandleTimeouts>;
  /** Aborting it during start kills the process at once (used by dispose). */
  signal?: AbortSignal;
}

type State = "starting" | "running" | "restarting" | "failed" | "stopped";

const STDERR_KEEP = 50;
const STDERR_SHOWN = 10;
const MAX_PARTIAL_LINE = 8192;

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
    references: {},
    rename: { prepareSupport: true },
    hover: { contentFormat: ["plaintext", "markdown"] },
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
  readonly provider: LanguageProvider;
  readonly readiness: Readiness;
  caps: ServerCaps = parseCapabilities(null);

  private readonly runtime: Runtime;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timeouts: HandleTimeouts;
  private state: State = "starting";
  private failure = "";
  private restarts = 0;
  private restartPromise: Promise<void> = Promise.resolve();
  private setup: EngineSetup | undefined;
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
    this.provider = deps.provider;
    this.runtime = deps.runtime;
    this.logger = deps.logger;
    this.clock = deps.clock ?? systemClock;
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...deps.timeouts };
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
          this.readiness.noteOpen();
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
      if (signal?.aborted) throw new Error("groot is shutting down");
      await handle.launch(signal);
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

  get pid(): number | undefined {
    return this.proc?.pid;
  }

  get status(): State {
    return this.state;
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
      engine: this.provider.engine().name ?? this.provider.engine().id,
      ...(this.setup?.statusDetail ? { detail: this.setup.statusDetail } : {}),
    };
  }

  openPaths(): string[] {
    return this.docs.paths();
  }

  isOpen(path: string): boolean {
    return this.docs.has(path);
  }

  async request<T = unknown>(method: string, params?: unknown, signal?: AbortSignal): Promise<T> {
    await this.usable();
    return (this.client as LspClient).request<T>(method, params, signal);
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
      if (e instanceof CancelledError || client !== this.client || this.state !== "running") {
        throw e;
      }
      this.logger.debug(`[lsp:${this.provider.id}] ${what} failed, using push: ${e}`);
    };
    if (this.caps.pullDiagnostics) {
      const start = this.clock.now();
      try {
        const r = await this.request<{ kind?: string; items?: LspDiagnostic[] } | null>(
          "textDocument/diagnostic",
          { textDocument: { uri: this.runtime.toFileUri(path) } },
          signal,
        );
        if (r?.kind === "full" && Array.isArray(r.items)) {
          return { items: r.items, fresh: true, ms: this.clock.now() - start };
        }
      } catch (e) {
        fallBack(e, "pull diagnostics");
      }
    }
    const setup = this.setup;
    const pull = setup?.pullDiagnostics;
    if (setup && pull) {
      const start = this.clock.now();
      const input: DiagnosticsPullInput = {
        request: (m, p) => this.request(m, p, signal),
        path,
        uri: this.runtime.toFileUri(path),
        isOpen: (p) => this.docs.has(p),
      };
      const mayLag = async (): Promise<boolean> => {
        if (this.timeouts.diagSettleMs <= 0) return false;
        if (!setup.diagnosticsMayLag) return true;
        try {
          return await setup.diagnosticsMayLag(input);
        } catch (e) {
          if (e instanceof CancelledError) throw e;
          return true;
        }
      };
      try {
        const once = () => pull(input);
        const [first, lag] = await Promise.all([once(), mayLag()]);
        let items = first;
        let settled = !lag;
        for (let i = 0; !settled && i < SETTLE_ROUNDS; i++) {
          await this.sleep(this.timeouts.diagSettleMs, signal);
          const next = await once();
          settled = JSON.stringify(next) === JSON.stringify(items);
          items = next;
        }
        // Still moving after the last round: show it, but with the stale note.
        return { items, fresh: settled, ms: this.clock.now() - start };
      } catch (e) {
        fallBack(e, "engine pull");
      }
    }
    return this.diag.wait(path, version, signal);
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
    if (this.state === "failed") throw new Error(this.failure);
    if (this.state === "stopped") throw new Error(`${this.provider.id} server is shut down`);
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
    this.setup ??= await provider.engine().prepare({ root, runtime, logger });
    if (signal?.aborted) throw new Error("groot is shutting down");
    const setup = this.setup;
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
    client.onNotification("$/progress", (params) => {
      const p = params as { token?: string | number; value?: { kind?: string } } | null;
      const kind = p?.value?.kind;
      if (p?.token !== undefined && (kind === "begin" || kind === "report" || kind === "end")) {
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
      this.stderrTail.push(line);
      if (this.stderrTail.length > STDERR_KEEP) this.stderrTail.shift();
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
    this.logger.error(
      `[lsp:${id}] exited unexpectedly (code ${code ?? "?"}, signal ${signal ?? "-"})`,
    );
    if (this.state === "starting") {
      this.client?.failPending(new Error(`${id} server exited during start`));
      return;
    }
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
      for (const [path, doc] of this.docs.entries()) this.sendDidOpen(path, doc);
      if (this.docs.size > 0) this.readiness.noteOpen();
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
