import type { Logger } from "../logger";
import { type Clock, systemClock } from "../lsp/readiness";
import { type HandleTimeouts, ServerHandle } from "../lsp/server-handle";
import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { extname, resolve } from "./paths";
import { resolveKeyRoot } from "./root-key";

export const DEFAULT_IDLE_MS = 600_000;
/**
 * A failed server is replaced on the next call, but only if it lived at least this long.
 * Else a broken server (it crashes at once) would be started again by every call.
 */
export const DEFAULT_RESTART_BACKOFF_MS = 10_000;

export interface RegistryDeps {
  runtime: Runtime;
  logger: Logger;
  providers: readonly LanguageProvider[];
  idleMs?: number;
  /** See `DEFAULT_RESTART_BACKOFF_MS`. */
  restartBackoffMs?: number;
  clock?: Clock;
  timeouts?: Partial<HandleTimeouts>;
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
  /** Clock time when the entry was created (its server started). */
  startedAt: number;
  /** Clock time of the creation or the last release. */
  lastUsedAt: number;
  /** Display name of the engine that runs or is being tried; "" before the first try. */
  engine: string;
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
    const keyRoot = await resolveKeyRoot(this.deps.runtime, provider, root, path);
    const key = `${keyRoot}\0${provider.id}`;
    if (this.disposed) throw new Error("groot is shutting down");

    let entry = this.entries.get(key);
    if (entry?.handle?.status === "failed") {
      // The call that saw the failure got its error. This one replaces the dead server,
      // unless that server died soon after its start: then the error comes again.
      const failed = entry.handle;
      const age = this.clock.now() - entry.startedAt;
      if (age < this.backoffMs) {
        const wait = Math.ceil((this.backoffMs - age) / 1000);
        throw new Error(
          `${failed.failureMessage}\n(groot does not start it again for ${wait} s: it failed ${Math.round(age / 1000)} s after its start)`,
        );
      }
      this.deps.logger.info(`[lsp:${provider.id}] replacing the failed server for ${keyRoot}`);
      this.entries.delete(key);
      this.cancelIdle(entry);
      void failed.shutdown().catch(() => {});
      entry = undefined;
    }
    if (!entry) {
      let made: Entry | undefined;
      const start = ServerHandle.start({
        ...this.deps,
        provider,
        root: keyRoot,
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
        startedAt: this.clock.now(),
        lastUsedAt: this.clock.now(),
        engine: "",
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
      created.start.catch(() => {
        // A failed start is not remembered: the next call tries again.
        if (this.entries.get(key) === created) this.entries.delete(key);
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
        if (e.inFlight === 0) this.armIdle(e);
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
