import type { Logger } from "../logger";
import { type Clock, systemClock } from "../lsp/readiness";
import { type HandleTimeouts, ServerHandle } from "../lsp/server-handle";
import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { extname, resolve } from "./paths";
import { resolveKey } from "./root-key";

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
}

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
}

/** A read-only view of one entry, for `groot_status`. */
export interface EntrySnapshot {
  provider: LanguageProvider;
  keyRoot: string;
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
  private readonly idleMs: number;
  private readonly backoffMs: number;
  private readonly clock: Clock;
  private disposed = false;
  private readonly disposing = new AbortController();
  private disposePromise: Promise<void> | undefined;

  constructor(private readonly deps: RegistryDeps) {
    this.idleMs = deps.idleMs ?? DEFAULT_IDLE_MS;
    this.backoffMs = deps.restartBackoffMs ?? DEFAULT_RESTART_BACKOFF_MS;
    this.clock = deps.clock ?? systemClock;
  }

  /** The provider for a file, or an error that lists the supported extensions. */
  providerFor(file: string): LanguageProvider {
    const found = this.deps.providers.find((p) => p.languageIdFor(file) !== undefined);
    if (found) return found;
    const ext = extname(file);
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
      inFlight: e.inFlight,
      lastUsedAt: e.lastUsedAt,
      handle: e.handle,
      engine: e.engine,
    }));
  }

  /** Clock time now (same clock as `lastUsedAt` and the readiness times). */
  now(): number {
    return this.clock.now();
  }

  /** Starts the server for the file's key on first use. */
  async acquire(root: string, file: string): Promise<Lease> {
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
    const key = `${keyRoot}\0${provider.id}`;
    if (this.disposed) throw new Error("groot is shutting down");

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
      let made: Entry | undefined;
      const start = ServerHandle.start({
        ...this.deps,
        provider,
        root: keyRoot,
        startFile,
        signal: this.disposing.signal,
        // Called after an await inside start, so `made` is set by then.
        onEngine: (name) => {
          if (made) made.engine = name;
        },
      });
      made = {
        key,
        provider,
        keyRoot,
        start,
        inFlight: 0,
        idleTimer: undefined,
        handle: undefined,
        lastUsedAt: this.clock.now(),
        engine: "",
        failureReturned: false,
      };
      entry = made;
      this.entries.set(key, entry);
      const created = entry;
      created.start.then(
        (h) => {
          created.handle = h;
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

  private cancelIdle(e: Entry): void {
    if (e.idleTimer !== undefined) this.clock.clearTimeout(e.idleTimer);
    e.idleTimer = undefined;
  }

  private armIdle(e: Entry): void {
    this.cancelIdle(e);
    e.idleTimer = this.clock.setTimeout(() => {
      e.idleTimer = undefined;
      if (e.inFlight > 0 || this.entries.get(e.key) !== e) return;
      this.entries.delete(e.key);
      this.deps.logger.info(`[lsp:${e.provider.id}] idle, shutting down ${e.keyRoot}`);
      e.start.then(
        (h) => h.shutdown(),
        () => {},
      );
    }, this.idleMs);
  }
}
