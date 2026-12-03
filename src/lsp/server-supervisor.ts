import type { Logger } from "../logger";
import type { Engine, EngineContext, EngineSetup, LanguageProvider } from "../providers/types";
import type { Runtime, SpawnedProcess } from "../runtime";
import { parseCapabilities, type ServerCaps } from "./caps";
import { CancelledError, LspClient, RequestTimeoutError } from "./client";
import type { Clock } from "./readiness";

export type ServerState = "starting" | "running" | "restarting" | "failed" | "stopped";

export interface SupervisorTimeouts {
  /** Wait for the `shutdown` reply. */
  shutdownMs: number;
  /** Total time from the start of shutdown until SIGKILL. */
  exitMs: number;
  /** Wait for the `initialize` reply. */
  initMs: number;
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

export interface SupervisorDeps {
  runtime: Runtime;
  logger: Logger;
  provider: LanguageProvider;
  /** Realpath of the workspace root. */
  root: string;
  /** Realpath of the file whose call starts the server. */
  startFile?: string;
  clock: Clock;
  timeouts: SupervisorTimeouts;
  /** Called with the display name of each engine the start tries, in order. */
  onEngine?: (name: string) => void;
  /** The engines to try instead of `provider.engines` (a server with a purpose). */
  engines?: (ctx: EngineContext) => Promise<Engine[]>;
}

/** What the supervisor tells the other parts of a server handle. */
export interface SupervisorHooks {
  /** New client, before `initialize`: add your handlers. */
  attach(client: LspClient, setup: EngineSetup): void;
  /** A failed start attempt was discarded, or a restart begins: drop the old server's state. */
  reset(): void;
  /** A restart's `initialize` is done: re-open the documents. */
  restarted(): void;
  /** The running server switched to another engine; called before `restarted`. */
  switched(setup: EngineSetup, caps: ServerCaps): void;
}

/** How long `EngineSetup.checkStart` may take before the start goes on without it. */
const CHECK_START_MS = 5000;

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
    // lsp_move_file asks for the import edits of a file move (willRenameFiles).
    fileOperations: { dynamicRegistration: false, willRename: true, didRename: true },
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
    // lsp_fix_imports: import quick fixes and the remove-unused source action, with edits.
    codeAction: {
      dynamicRegistration: false,
      isPreferredSupport: true,
      dataSupport: true,
      resolveSupport: { properties: ["edit"] },
      codeActionLiteralSupport: {
        codeActionKind: { valueSet: ["", "quickfix", "source", "source.removeUnusedImports"] },
      },
    },
  },
};

/**
 * For an engine that asks for file renames. Some servers send a file rename only when all three
 * resource operations are declared; groot applies renames and refuses create and delete.
 */
const FILE_RENAME_CAPABILITIES = {
  ...CLIENT_CAPABILITIES,
  workspace: {
    ...CLIENT_CAPABILITIES.workspace,
    workspaceEdit: {
      documentChanges: true,
      resourceOperations: ["create", "rename", "delete"],
      failureHandling: "abort",
    },
  },
};

/**
 * One language server process and its JSON-RPC client: start with engine fallback, the
 * state machine, crash and restart, shutdown, the stderr tail and requests with a timeout.
 */
export class ServerSupervisor {
  private readonly root: string;
  private readonly startFile: string | undefined;
  private readonly provider: LanguageProvider;
  private readonly runtime: Runtime;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timeouts: SupervisorTimeouts;
  private readonly onEngine: ((name: string) => void) | undefined;
  private readonly enginesOf: ((ctx: EngineContext) => Promise<Engine[]>) | undefined;
  /** Engines after the one that runs, for a switch (see `EngineSetup.onNotification`). */
  private remaining: Engine[] = [];
  private readonly hooks: SupervisorHooks;
  private _state: ServerState = "starting";
  private _caps: ServerCaps = parseCapabilities(null);
  private failure = "";
  /** Set once a call got the failure error (from `request` or the `usable` gate). */
  private failureShown = false;
  /** Clock time of the last spawn (first start or restart). */
  private launchAt = 0;
  private restarts = 0;
  /** Clock time of the last crash that was not during start. */
  private lastCrashAt = 0;
  private restartPromise: Promise<void> = Promise.resolve();
  private _setup: EngineSetup | undefined;
  /** The engine that runs (or is being tried during start). */
  private _engine: Engine | undefined;
  /** True while a start attempt fails over to another engine if it fails. */
  private fallbackLeft = false;
  private proc: SpawnedProcess | undefined;
  private _client: LspClient | undefined;
  private procExited: Promise<void> = Promise.resolve();
  private stopping = false;
  private stopPromise: Promise<void> | undefined;
  private readonly stderrTail: string[] = [];

  constructor(deps: SupervisorDeps, hooks: SupervisorHooks) {
    this.root = deps.root;
    this.startFile = deps.startFile;
    this.provider = deps.provider;
    this.runtime = deps.runtime;
    this.logger = deps.logger;
    this.clock = deps.clock;
    this.timeouts = deps.timeouts;
    this.onEngine = deps.onEngine;
    this.enginesOf = deps.engines;
    this.hooks = hooks;
  }

  /**
   * Tries the engines with fallback and runs the initialize handshake. On failure kills the
   * process and throws with the last stderr lines. Aborting `signal` kills the process at once.
   */
  async start(signal?: AbortSignal): Promise<void> {
    const onAbort = () => void this.killNow();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await this.startEngines(signal);
    } catch (e) {
      this._state = "failed";
      await this.killNow();
      throw this.withStderr(e);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
    this._state = "running";
  }

  get state(): ServerState {
    return this._state;
  }

  get caps(): ServerCaps {
    return this._caps;
  }

  /** The engine's setup; set while an engine is tried or runs. */
  get setup(): EngineSetup | undefined {
    return this._setup;
  }

  /** The engine that runs (or is being tried during start). */
  get engine(): Engine | undefined {
    return this._engine;
  }

  /** The client of the current process. A restart replaces it. */
  get client(): LspClient | undefined {
    return this._client;
  }

  get pid(): number | undefined {
    return this.proc?.pid;
  }

  /** The error text of a failed server (with the last stderr lines); "" if it did not fail. */
  get failureMessage(): string {
    return this.failure;
  }

  /** Clock time when the current (or last) server process was spawned. */
  get launchedAt(): number {
    return this.launchAt;
  }

  /** True once a call got the failure error. */
  get failureReported(): boolean {
    return this.failureShown;
  }

  /** Last stderr lines, oldest first. */
  lastStderr(n = STDERR_SHOWN): string[] {
    return this.stderrTail.slice(-n);
  }

  async request<T = unknown>(method: string, params?: unknown, signal?: AbortSignal): Promise<T> {
    await this.usable();
    const ms = this._setup?.requestMs ?? this.timeouts.requestMs;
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
      return await (this._client as LspClient).request<T>(method, params, ac.signal);
    } catch (e) {
      if (timedOut && e instanceof CancelledError && !signal?.aborted) {
        throw new RequestTimeoutError(method, ms);
      }
      // A call's request got the failure (pending at the crash). groot's own requests
      // (a restart's initialize, a readiness pull) do not count.
      if (this._state === "failed" && e instanceof Error && e.message === this.failure) {
        this.failureShown = true;
      }
      throw e;
    } finally {
      if (timer !== undefined) this.clock.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  notify(method: string, params?: unknown): void {
    this._client?.notify(method, params);
  }

  /** `shutdown`, `exit`, wait, then SIGKILL. Safe to call twice. */
  shutdown(): Promise<void> {
    this.stopPromise ??= this.doShutdown();
    return this.stopPromise;
  }

  private async doShutdown(): Promise<void> {
    this.stopping = true;
    await this.restartPromise.catch(() => {});
    const wasRunning = this._state === "running";
    this._state = "stopped";
    const proc = this.proc;
    const client = this._client;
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
    this._client?.close();
    await this.race(this.procExited, 1000);
  }

  /** Waits out a restart; throws if the server failed or is shut down. */
  async usable(): Promise<void> {
    while (this._state === "restarting") await this.restartPromise;
    if (this._state === "failed") {
      this.failureShown = true;
      throw new Error(this.failure);
    }
    if (this._state === "stopped") throw new Error(`${this.provider.id} server is shut down`);
  }

  /**
   * Tries the provider's engines in order. A failed start with an engine left logs one
   * warning, stops the process and tries the next engine.
   */
  private async startEngines(signal?: AbortSignal): Promise<void> {
    const { provider, runtime, logger, root, startFile } = this;
    const ctx = { root, runtime, logger, ...(startFile ? { startFile } : {}) };
    const engines = await (this.enginesOf ?? provider.engines.bind(provider))(ctx);
    if (engines.length === 0) throw new Error(`${provider.id}: no engine to start`);
    for (let i = 0; i < engines.length; i++) {
      const engine = engines[i] as Engine;
      const next = engines[i + 1];
      this._engine = engine;
      this.fallbackLeft = next !== undefined;
      this.onEngine?.(engineName(engine));
      try {
        if (signal?.aborted) throw new Error("groot is shutting down");
        this._setup = await engine.prepare(ctx);
        await this.launch(signal);
        if (next) await this.checkStart(this._setup);
        this.fallbackLeft = false;
        this.remaining = engines.slice(i + 1);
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

  /** Runs the engine's start check; a refusal fails this attempt (the next engine starts). */
  private async checkStart(setup: EngineSetup): Promise<void> {
    const client = this._client;
    if (!setup.checkStart || !client) return;
    const id = this.provider.id;
    // An exit during the check fails this attempt: the check swallows request errors, and a
    // dead process must not be marked as running.
    const exited = this.procExited.then((): never => {
      throw new Error(`${id} server exited during start`);
    });
    const done = new AbortController();
    try {
      const reason = await this.race(
        Promise.race([
          setup.checkStart({
            request: (method, params) => client.request(method, params),
            notify: (method, params) => client.notify(method, params),
            signal: done.signal,
            ...(this.startFile ? { startFile: this.startFile } : {}),
          }),
          exited,
        ]),
        CHECK_START_MS,
      );
      if (typeof reason === "string") throw new Error(reason);
    } finally {
      // After a timeout the check undoes what it opened now, before groot opens its documents.
      done.abort();
    }
  }

  /** An engine notification; a reason from the engine switches the server (see `EngineSetup`). */
  engineNotice(method: string, params: unknown): void {
    const reason = this._setup?.onNotification?.(method, params);
    if (typeof reason === "string") this.switchEngine(reason);
  }

  /**
   * The running engine cannot serve this root: start the next engine of the list in its
   * place, like a crash restart (pending requests fail with "retry", documents re-open).
   */
  private switchEngine(reason: string): void {
    const next = this.remaining[0];
    if (this._state !== "running" || this.stopping || !next) return;
    this.remaining = this.remaining.slice(1);
    const id = this.provider.id;
    const from = this._engine ? engineName(this._engine) : id;
    this.logger.info(
      `[lsp:${id}] ${from} cannot serve this root: ${reason}; using ${engineName(next)}`,
    );
    this._state = "restarting";
    this._client?.failPending(new Error(`${id} server switched to ${engineName(next)} — retry`));
    const { runtime, logger, root, startFile } = this;
    const ctx = { root, runtime, logger, ...(startFile ? { startFile } : {}) };
    // Set before the first await: a caller that reads the engine meanwhile sees the next one.
    this._engine = next;
    this.onEngine?.(engineName(next));
    this.restartPromise = (async () => {
      await this.discardAttempt();
      try {
        this._setup = await next.prepare(ctx);
        await this.launch();
        this.hooks.switched(this._setup, this._caps);
        this.hooks.restarted();
        if (!this.stopping) this._state = "running";
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.fail(`${id} server could not switch to ${engineName(next)}: ${msg}`, msg);
        this.proc?.kill("SIGKILL");
      }
    })();
  }

  /** Stops a failed start attempt so the next engine starts clean. */
  private async discardAttempt(): Promise<void> {
    const proc = this.proc;
    const client = this._client;
    const exited = this.procExited;
    // Unset first: the exit of this process is not a crash of the server.
    this.proc = undefined;
    this._client = undefined;
    proc?.kill("SIGKILL");
    client?.close();
    await this.race(exited, 1000);
    this.procExited = Promise.resolve();
    this._setup = undefined;
    this._caps = parseCapabilities(null);
    this.stderrTail.length = 0;
    // Progress or pushes of the failed server must not count for the next one.
    this.hooks.reset();
  }

  private async launch(signal?: AbortSignal): Promise<void> {
    const { provider, runtime, logger, root } = this;
    if (signal?.aborted) throw new Error("groot is shutting down");
    const setup = this._setup;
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
    this._client = client;
    this.registerHandlers(client, setup);
    this.hooks.attach(client, setup);

    const rootUri = runtime.toFileUri(root);
    const init = await this.race(
      client.request("initialize", {
        processId: runtime.pid,
        clientInfo: { name: "groot-mcp" },
        rootUri,
        workspaceFolders: [{ uri: rootUri, name: "root" }],
        capabilities: setup.fileRenames ? FILE_RENAME_CAPABILITIES : CLIENT_CAPABILITIES,
        initializationOptions: setup.initializationOptions,
      }),
      this.timeouts.initMs,
      () => {
        throw new Error(`${provider.id} server did not answer initialize in time`);
      },
    );
    this._caps = parseCapabilities(init);
    client.notify("initialized", {});
  }

  /** The handlers that need no other part; `hooks.attach` adds the rest. */
  private registerHandlers(client: LspClient, setup: EngineSetup): void {
    const id = this.provider.id;
    client.onRequest("window/workDoneProgress/create", () => null);
    client.onRequest("client/registerCapability", () => null);
    client.onRequest("client/unregisterCapability", () => null);
    client.onRequest("workspace/workspaceFolders", () => [
      { uri: this.runtime.toFileUri(this.root), name: "root" },
    ]);
    client.onRequest("workspace/configuration", (params) => {
      const items =
        (params as { items?: { section?: string; scopeUri?: string }[] } | null)?.items ?? [];
      return Promise.all(items.map((i) => setup.configuration(i.section, i.scopeUri)));
    });
    client.onNotification("window/logMessage", (params) => {
      const m = (params as { message?: string } | null)?.message;
      if (m) this.logger.debug(`[lsp:${id}] log: ${m}`);
    });
    client.onOtherNotification((method, params) => {
      if (client === this._client) this.engineNotice(method, params);
    });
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
    proc.onExit(() => {
      partial += decoder.decode();
      push(partial.replace(/\r$/, ""));
    });
  }

  private onProcessExit(proc: SpawnedProcess, code: number | null, signal: string | null): void {
    if (proc !== this.proc || this.stopping || this._state === "failed") return;
    const id = this.provider.id;
    const line = `[lsp:${id}] exited unexpectedly (code ${code ?? "?"}, signal ${signal ?? "-"})`;
    // A start with another engine left logs one warning for the whole fallback instead.
    if (this._state === "starting" && this.fallbackLeft) this.logger.debug(line);
    else this.logger.error(line);
    if (this._state === "starting") {
      this._client?.failPending(new Error(`${id} server exited during start`));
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
    this._state = "restarting";
    this._client?.failPending(new Error(`${id} server crashed and was restarted — retry`));
    this._client?.close();
    this.restartPromise = this.restart();
  }

  private async restart(): Promise<void> {
    this.logger.info(`[lsp:${this.provider.id}] restarting`);
    this.hooks.reset();
    try {
      await this.launch();
      this.hooks.restarted();
      if (!this.stopping) this._state = "running";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.fail(`${this.provider.id} server could not restart: ${msg}`, msg);
      // A server that hangs in initialize must not keep running.
      this.proc?.kill("SIGKILL");
    }
  }

  private fail(headline: string, logText: string): void {
    if (this._state === "failed") return;
    this._state = "failed";
    const lines = this.lastStderr();
    this.failure = lines.length > 0 ? `${headline}\n${lines.join("\n")}` : headline;
    this.logger.error(`[lsp:${this.provider.id}] ${logText}; the server stays down`);
    this._client?.failPending(new Error(this.failure));
    this._client?.close(new Error(this.failure));
  }

  private withStderr(e: unknown): Error {
    const msg = e instanceof Error ? e.message : String(e);
    const lines = this.lastStderr();
    return new Error(lines.length > 0 ? `${msg}\n${lines.join("\n")}` : msg);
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
