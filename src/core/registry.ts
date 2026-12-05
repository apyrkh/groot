import type { Logger } from "../logger";
import { type Clock, systemClock } from "../lsp/readiness";
import { type HandleTimeouts, ServerHandle } from "../lsp/server-handle";
import type { Engine, LanguageProvider, StructureProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { extname, resolve } from "./paths";
import { resolveKey } from "./root-key";
import type { StopReason } from "./status";

export const DEFAULT_IDLE_MS = 600_000;
/**
 * A failed server is replaced on the next call, but only if it lived at least this long.
 * Else a broken server (it crashes at once) would be started again by every call.
 * A failed start is not tried again for this long either (an init timeout must not block
 * every call).
 */
export const DEFAULT_RESTART_BACKOFF_MS = 10_000;
/** The server budget never stops a server used less than this long ago. */
export const DEFAULT_MIN_EVICT_IDLE_MS = 120_000;

export interface RegistryDeps {
  runtime: Runtime;
  logger: Logger;
  providers: readonly LanguageProvider[];
  /** Languages read only by groot's own parser: their files get a "not available" error. */
  structures?: readonly StructureProvider[];
  idleMs?: number;
  /** See `DEFAULT_RESTART_BACKOFF_MS`. */
  restartBackoffMs?: number;
  clock?: Clock;
  timeouts?: Partial<HandleTimeouts>;
  /** Server cap (the new server counted); 0 or missing = off. */
  maxServers?: number;
  /** Process-tree RSS budget of the running servers; 0 or missing = off. */
  memoryBudgetBytes?: number;
  /** See `DEFAULT_MIN_EVICT_IDLE_MS`. */
  minEvictIdleMs?: number;
  /** Open-document limit of each server; default `MAX_OPEN_DOCS`. */
  maxDocs?: number;
}

/**
 * What a server is for. Missing: the server that serves the root. `diagnostics`: a separate
 * server for diagnostics, when the provider asks for one (`LanguageProvider.diagnosticsEngines`).
 */
export type ServerPurpose = "diagnostics";

/** A use of one server. Release it when the call is done, so idle timing can start. */
export interface Lease {
  handle: ServerHandle;
  provider: LanguageProvider;
  release(): void;
}

interface Entry {
  key: string;
  provider: LanguageProvider;
  keyRoot: string;
  purpose: ServerPurpose | undefined;
  start: Promise<ServerHandle>;
  inFlight: number;
  idleTimer: unknown;
  /** Set when the start promise resolves. */
  handle: ServerHandle | undefined;
  /** Clock time of the creation or the last release. */
  lastUsedAt: number;
  /** Display name of the engine that runs or is being tried; "" before the first try. */
  engine: string;
  /** Set when `acquire` threw the failure error of the failed handle. */
  failureReturned: boolean;
  /** Kills the process while it starts (`kill`). */
  abort: AbortController;
  /** An extra server: outside the server budget, so it never stops a language server. */
  extra: boolean;
}

/** A server the registry stopped, for `groot_status`. */
export interface StoppedServer {
  provider: LanguageProvider;
  keyRoot: string;
  purpose?: ServerPurpose;
  engine: string;
  /** Clock time of the stop. */
  at: number;
  reason: StopReason;
}

/** How many stops `groot_status` remembers. */
const STOPPED_KEPT = 5;

/** A read-only view of one entry, for `groot_status`. */
export interface EntrySnapshot {
  provider: LanguageProvider;
  keyRoot: string;
  purpose?: ServerPurpose;
  inFlight: number;
  lastUsedAt: number;
  /** Missing while the server is still starting. */
  handle: ServerHandle | undefined;
  /** Display name of the engine being tried while starting; "" before the first try. */
  engine: string;
}

export class ProviderRegistry {
  private readonly entries = new Map<string, Entry>();
  /** The last failed start per key: its clock time and error text. */
  private readonly failedStarts = new Map<string, { at: number; message: string }>();
  /** The last stops, newest first, with their keys. */
  private stops: (StoppedServer & { key: string })[] = [];
  private readonly idleMs: number;
  private readonly backoffMs: number;
  private readonly clock: Clock;
  private readonly maxServers: number;
  private readonly memoryBudgetBytes: number;
  private readonly minEvictIdleMs: number;
  /** The budget checks, one at a time. */
  private budgetChain: Promise<void> = Promise.resolve();
  private disposed = false;
  private readonly disposing = new AbortController();
  private disposePromise: Promise<void> | undefined;

  constructor(private readonly deps: RegistryDeps) {
    this.idleMs = deps.idleMs ?? DEFAULT_IDLE_MS;
    this.backoffMs = deps.restartBackoffMs ?? DEFAULT_RESTART_BACKOFF_MS;
    this.clock = deps.clock ?? systemClock;
    this.maxServers = deps.maxServers ?? 0;
    this.memoryBudgetBytes = deps.memoryBudgetBytes ?? 0;
    this.minEvictIdleMs = deps.minEvictIdleMs ?? DEFAULT_MIN_EVICT_IDLE_MS;
  }

  /** The provider for a file, or an error that lists the supported extensions. */
  providerFor(file: string): LanguageProvider {
    const found = this.deps.providers.find((p) => p.languageIdFor(file) !== undefined);
    if (found) return found;
    const ext = extname(file);
    if (this.deps.structures?.some((s) => s.extensions.includes(ext)))
      throw new Error(
        `not available for ${ext} files: groot reads only their structure (outline, at, grep)`,
      );
    const supported = this.deps.providers.flatMap((p) => p.extensions).join(" ");
    throw new Error(`no provider for ${ext || "this file"} (supported: ${supported})`);
  }

  get size(): number {
    return this.entries.size;
  }

  /** The entries now, with no side effects: nothing starts and no timer changes. */
  snapshot(): EntrySnapshot[] {
    return [...this.entries.values()].map((e) => ({
      provider: e.provider,
      keyRoot: e.keyRoot,
      ...(e.purpose ? { purpose: e.purpose } : {}),
      inFlight: e.inFlight,
      lastUsedAt: e.lastUsedAt,
      handle: e.handle,
      engine: e.engine,
    }));
  }

  /** The last servers stopped for idle time or the budget, newest first. */
  stopped(): StoppedServer[] {
    return this.stops.map(({ key: _, ...rest }) => rest);
  }

  /** Clock time now (same clock as `lastUsedAt` and the readiness times). */
  now(): number {
    return this.clock.now();
  }

  /**
   * Starts the server for the file's key on first use. With a purpose, the provider may name
   * a separate server for it (from the engine that serves the root); else the root's server.
   */
  async acquire(root: string, file: string, purpose?: ServerPurpose): Promise<Lease> {
    if (this.disposed) throw new Error("groot is shutting down");
    const path = resolve(root, file);
    const provider = this.providerFor(path);
    // The real file is the start file of a new server: no await between the entry check
    // and the entry's creation.
    const { keyRoot, realFile: startFile } = await resolveKey(
      this.deps.runtime,
      provider,
      root,
      path,
    );
    if (this.disposed) throw new Error("groot is shutting down");
    const main = await this.lease(provider, keyRoot, startFile);
    if (purpose === undefined || !provider.diagnosticsEngines) return main;
    const { runtime, logger } = this.deps;
    const ctx = { root: keyRoot, runtime, logger, startFile };
    let engines: Engine[] | undefined;
    try {
      engines = await provider.diagnosticsEngines(ctx, main.handle.engineId ?? "");
    } catch (e) {
      main.release();
      throw e;
    }
    if (!engines) return main;
    main.release();
    if (this.disposed) throw new Error("groot is shutting down");
    const own = engines;
    return this.lease(provider, keyRoot, startFile, { purpose, engines: async () => own });
  }

  /**
   * A lease on the server of a provider that claims no file itself (an extra server), for the
   * root of the language server that serves `startFile`; started on first use.
   */
  acquireFor(provider: LanguageProvider, keyRoot: string, startFile: string): Promise<Lease> {
    if (this.disposed) throw new Error("groot is shutting down");
    return this.lease(provider, keyRoot, startFile, undefined, true);
  }

  /**
   * Kills the server of a key at once (SIGKILL, no `shutdown`), also while it starts, and
   * forgets it: the next lease starts a new process. For a server that missed a deadline. With
   * `handle`, only the entry of that handle: a newer server of the key is left alone.
   */
  kill(provider: LanguageProvider, keyRoot: string, handle?: ServerHandle): void {
    const key = `${keyRoot}\0${provider.id}`;
    const e = this.entries.get(key);
    if (!e || (handle && e.handle !== handle)) return;
    this.entries.delete(key);
    this.cancelIdle(e);
    this.deps.logger.info(`[lsp:${provider.id}] missed its deadline, killed`);
    e.abort.abort();
    e.start.then(
      (h) => h.kill(),
      () => {},
    );
  }

  /** A lease on the entry of a key, created (and its server started) on first use. */
  private async lease(
    provider: LanguageProvider,
    keyRoot: string,
    startFile: string,
    extra?: { purpose: ServerPurpose; engines: () => Promise<Engine[]> },
    extraServer = false,
  ): Promise<Lease> {
    const key = `${keyRoot}\0${provider.id}${extra ? `\0${extra.purpose}` : ""}`;

    let entry = this.entries.get(key);
    if (entry?.handle?.status === "failed") {
      const failed = entry.handle;
      // A5: the first call after a second crash gets the error with the stderr lines.
      if (!failed.failureReported && !entry.failureReturned) {
        entry.failureReturned = true;
        throw new Error(failed.failureMessage);
      }
      // A call got the error, so this one replaces the dead server, unless its last
      // process (the first start or the restart) was spawned a short time ago.
      const age = this.clock.now() - failed.launchedAt;
      if (age < this.backoffMs) {
        const wait = Math.ceil((this.backoffMs - age) / 1000);
        throw new Error(
          `${failed.failureMessage}\n(it failed soon after its start; groot tries a new start in ${wait} s)`,
        );
      }
      this.deps.logger.info(`[lsp:${provider.id}] replacing the failed server for ${keyRoot}`);
      this.entries.delete(key);
      this.cancelIdle(entry);
      // A call that still holds a lease keeps the failure text; its release shuts it down.
      if (entry.inFlight === 0) void failed.shutdown().catch(() => {});
      entry = undefined;
    }
    if (!entry) {
      const last = this.failedStarts.get(key);
      if (last) {
        const wait = last.at + this.backoffMs - this.clock.now();
        if (wait > 0) {
          throw new Error(
            `${last.message}\n(groot tries a new start in ${Math.ceil(wait / 1000)} s)`,
          );
        }
        this.failedStarts.delete(key);
      }
      // Started again: its stop is old news.
      this.stops = this.stops.filter((r) => r.key !== key);
      let made: Entry | undefined;
      const abort = new AbortController();
      const start = ServerHandle.start({
        ...this.deps,
        provider,
        root: keyRoot,
        startFile,
        signal: AbortSignal.any([this.disposing.signal, abort.signal]),
        ...(extra ? { engines: extra.engines } : {}),
        // Called after an await inside start, so `made` is set by then.
        onEngine: (name) => {
          if (made) made.engine = name;
        },
      });
      made = {
        key,
        provider,
        keyRoot,
        purpose: extra?.purpose,
        start,
        inFlight: 0,
        idleTimer: undefined,
        handle: undefined,
        lastUsedAt: this.clock.now(),
        engine: "",
        failureReturned: false,
        abort,
        extra: extraServer,
      };
      entry = made;
      this.entries.set(key, entry);
      const created = entry;
      created.start.then(
        (h) => {
          created.handle = h;
          // After the start: a start that fails stops no other server.
          if (!created.extra) this.checkBudgetLater(created);
        },
        () => {},
      );
      created.start.catch((err: unknown) => {
        // A failed start is not kept as an entry: a call after the backoff tries again.
        if (this.entries.get(key) !== created) return;
        this.entries.delete(key);
        const message = err instanceof Error ? err.message : String(err);
        if (!this.disposed) this.failedStarts.set(key, { at: this.clock.now(), message });
      });
    }
    const e = entry;
    e.inFlight++;
    this.cancelIdle(e);
    let handle: ServerHandle;
    try {
      handle = await e.start;
    } catch (err) {
      e.inFlight--;
      throw err;
    }
    let released = false;
    return {
      handle,
      provider,
      release: () => {
        if (released) return;
        released = true;
        e.inFlight--;
        e.lastUsedAt = this.clock.now();
        if (e.inFlight > 0) return;
        if (this.entries.get(e.key) === e) this.armIdle(e);
        // A replaced failed entry: the last lease shuts its handle down.
        else if (handle.status === "failed") void handle.shutdown().catch(() => {});
      },
    };
  }

  /** Shuts down every server and refuses new calls. Safe to call twice. */
  dispose(): Promise<void> {
    this.disposePromise ??= this.doDispose();
    return this.disposePromise;
  }

  private async doDispose(): Promise<void> {
    this.disposed = true;
    // Servers still in initialize are killed at once; the front-end exit cap is short.
    this.disposing.abort();
    const entries = [...this.entries.values()];
    this.entries.clear();
    for (const e of entries) this.cancelIdle(e);
    await Promise.all(
      entries.map((e) =>
        e.start.then(
          (h) => h.shutdown(),
          () => {},
        ),
      ),
    );
  }

  /** Runs the budget check after the current one; the calling call does not wait for it. */
  private checkBudgetLater(made: Entry): void {
    if (this.maxServers === 0 && this.memoryBudgetBytes === 0) return;
    this.budgetChain = this.budgetChain
      .then(() => this.checkBudget(made))
      .catch((err: unknown) => this.deps.logger.warn(`server budget check failed: ${err}`));
  }

  /**
   * An entry the budget may stop now: not the new one, running, no call in flight, unused
   * for `minEvictIdleMs`.
   */
  private evictable(e: Entry, made: Entry): boolean {
    return (
      e !== made &&
      !e.extra &&
      this.entries.get(e.key) === e &&
      e.handle?.status === "running" &&
      e.inFlight === 0 &&
      this.clock.now() - e.lastUsedAt >= this.minEvictIdleMs
    );
  }

  /** Candidates, least recently used first. */
  private candidates(made: Entry, among: Iterable<Entry> = this.entries.values()): Entry[] {
    return [...among]
      .filter((e) => this.evictable(e, made))
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt);
  }

  /** Entries with a live or starting process: a crashed server does not count. */
  private liveCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (!e.extra && e.handle?.status !== "failed") n++;
    return n;
  }

  private async checkBudget(made: Entry): Promise<void> {
    if (this.disposed) return;
    const cap = this.maxServers;
    if (cap > 0 && this.liveCount() > cap) {
      for (const e of this.candidates(made)) {
        if (this.liveCount() <= cap) break;
        this.stop(e, { kind: "cap", limit: cap });
      }
      const n = this.liveCount();
      if (n > cap) {
        this.deps.logger.info(
          `server cap ${cap} exceeded: ${n} servers, no more can be stopped now`,
        );
      }
    }
    const budget = this.memoryBudgetBytes;
    if (budget === 0 || this.disposed) return;
    const running = [...this.entries.values()].filter(
      (e) => e !== made && !e.extra && e.handle?.status === "running" && e.handle.pid !== undefined,
    );
    if (running.length === 0) return;
    const rss = await this.deps.runtime.processTreeRss(running.map((e) => e.handle?.pid ?? 0));
    if (rss.size === 0) {
      this.deps.logger.debug("server budget: RSS not available, memory budget skipped");
      return;
    }
    // A call may have taken, stopped or restarted a server during the await: only entries
    // still current with the measured process count, and `candidates` checks them again.
    const bytes = new Map<Entry, number>();
    for (const e of running) {
      const pid = e.handle?.pid;
      const b = pid === undefined ? undefined : rss.get(pid);
      if (this.entries.get(e.key) === e && b !== undefined) bytes.set(e, b);
    }
    let total = 0;
    for (const b of bytes.values()) total += b;
    for (const e of this.candidates(made, bytes.keys())) {
      if (total <= budget) break;
      this.stop(e, { kind: "memory", budgetBytes: budget });
      total -= bytes.get(e) ?? 0;
    }
    if (total > budget) {
      this.deps.logger.info(
        `memory budget exceeded: servers use ${Math.round(total / 1048576)} MB, no more can be stopped now`,
      );
    }
  }

  /** Stops a server the way the idle timer does; the next call starts a new one. */
  private stop(e: Entry, reason: StopReason): void {
    this.entries.delete(e.key);
    this.cancelIdle(e);
    const why =
      reason.kind === "idle"
        ? "idle"
        : reason.kind === "cap"
          ? `server cap ${reason.limit}`
          : `memory budget ${Math.round(reason.budgetBytes / 1048576)} MB`;
    this.deps.logger.info(`[lsp:${e.provider.id}] ${why}, shutting down ${e.keyRoot}`);
    const record = {
      key: e.key,
      provider: e.provider,
      keyRoot: e.keyRoot,
      ...(e.purpose ? { purpose: e.purpose } : {}),
      engine: e.handle?.engineName || e.engine,
      at: this.clock.now(),
      reason,
    };
    // A crashed server is not an idle or budget stop: its failure stays the story.
    if (e.handle?.status !== "failed") {
      this.stops = [record, ...this.stops.filter((r) => r.key !== e.key)].slice(0, STOPPED_KEPT);
    }
    e.start.then(
      (h) => h.shutdown(),
      () => {},
    );
  }

  private cancelIdle(e: Entry): void {
    if (e.idleTimer !== undefined) this.clock.clearTimeout(e.idleTimer);
    e.idleTimer = undefined;
  }

  private armIdle(e: Entry): void {
    this.cancelIdle(e);
    e.idleTimer = this.clock.setTimeout(() => {
      e.idleTimer = undefined;
      if (e.inFlight > 0 || this.entries.get(e.key) !== e) return;
      this.stop(e, { kind: "idle" });
    }, this.idleMs);
  }
}
