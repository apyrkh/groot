import type { Logger } from "../logger";
import type { Clock } from "../lsp/readiness";
import { type HandleTimeouts, ServerHandle } from "../lsp/server-handle";
import type { Engine, LanguageProvider, StructureProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { extname, resolve } from "./paths";
import { resolveKey } from "./root-key";

export interface RegistryDeps {
  runtime: Runtime;
  logger: Logger;
  providers: readonly LanguageProvider[];
  /** Languages read only by groot's own parser: their files get a "not available" error. */
  structures?: readonly StructureProvider[];
  clock?: Clock;
  timeouts?: Partial<HandleTimeouts>;
  /** Open-document limit of each server; default `MAX_OPEN_DOCS`. */
  maxDocs?: number;
}

/**
 * What a server is for. Missing: the server that serves the root. `diagnostics`: a separate
 * server for diagnostics, when the provider asks for one (`LanguageProvider.diagnosticsEngines`).
 */
export type ServerPurpose = "diagnostics";

interface Entry {
  /** A start that failed stays here: each later use gets the same error, and nothing starts again. */
  start: Promise<ServerHandle>;
  /** Set when the start promise resolves. */
  handle: ServerHandle | undefined;
  /** Kills the process while it starts (`kill`). */
  abort: AbortController;
}

/** The servers of one command: one per root and provider, started on first use, up until `dispose`. */
export class ProviderRegistry {
  private readonly entries = new Map<string, Entry>();
  private disposed = false;
  private readonly disposing = new AbortController();
  private disposePromise: Promise<void> | undefined;

  constructor(private readonly deps: RegistryDeps) {}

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

  /**
   * The server for the file's key, started on first use. With a purpose, the provider may name
   * a separate server for it (from the engine that serves the root); else the root's server.
   */
  async acquire(root: string, file: string, purpose?: ServerPurpose): Promise<ServerHandle> {
    this.checkOpen();
    const path = resolve(root, file);
    const provider = this.providerFor(path);
    // The real file is the start file of a new server.
    const { keyRoot, realFile: startFile } = await resolveKey(
      this.deps.runtime,
      provider,
      root,
      path,
    );
    this.checkOpen();
    const main = await this.serverOf(provider, keyRoot, startFile);
    if (purpose === undefined || !provider.diagnosticsEngines) return main;
    const { runtime, logger } = this.deps;
    const ctx = { root: keyRoot, runtime, logger, startFile };
    const engines = await provider.diagnosticsEngines(ctx, main.engineId ?? "");
    if (!engines) return main;
    this.checkOpen();
    return this.serverOf(provider, keyRoot, startFile, { purpose, engines: async () => engines });
  }

  /**
   * The server of a provider that claims no file itself (an extra server), for the root of the
   * language server that serves `startFile`; started on first use.
   */
  async acquireFor(
    provider: LanguageProvider,
    keyRoot: string,
    startFile: string,
  ): Promise<ServerHandle> {
    this.checkOpen();
    return this.serverOf(provider, keyRoot, startFile);
  }

  /**
   * Kills the server of a key at once (SIGKILL, no `shutdown`), also while it starts, and
   * forgets it: the next use starts a new process. For a server that missed a deadline. With
   * `handle`, only the entry of that handle: a newer server of the key is left alone.
   */
  kill(provider: LanguageProvider, keyRoot: string, handle?: ServerHandle): void {
    const key = `${keyRoot}\0${provider.id}`;
    const e = this.entries.get(key);
    if (!e || (handle && e.handle !== handle)) return;
    this.entries.delete(key);
    this.deps.logger.info(`[lsp:${provider.id}] missed its deadline, killed`);
    e.abort.abort();
    e.start.then(
      (h) => h.kill(),
      () => {},
    );
  }

  private checkOpen(): void {
    if (this.disposed) throw new Error("groot is shutting down");
  }

  /** The server of a key. No await before the entry is set, so calls at once share one start. */
  private serverOf(
    provider: LanguageProvider,
    keyRoot: string,
    startFile: string,
    own?: { purpose: ServerPurpose; engines: () => Promise<Engine[]> },
  ): Promise<ServerHandle> {
    const key = `${keyRoot}\0${provider.id}${own ? `\0${own.purpose}` : ""}`;
    const known = this.entries.get(key);
    if (known) return known.start;
    const abort = new AbortController();
    const start = ServerHandle.start({
      ...this.deps,
      provider,
      root: keyRoot,
      startFile,
      signal: AbortSignal.any([this.disposing.signal, abort.signal]),
      ...(own ? { engines: own.engines } : {}),
    });
    const entry: Entry = { start, handle: undefined, abort };
    this.entries.set(key, entry);
    start.then(
      (h) => {
        entry.handle = h;
      },
      () => {},
    );
    return start;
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
    await Promise.all(
      entries.map((e) =>
        e.start.then(
          (h) => h.shutdown(),
          () => {},
        ),
      ),
    );
  }
}
