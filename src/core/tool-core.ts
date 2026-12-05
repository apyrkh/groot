import type { Logger } from "../logger";
import { CancelledError } from "../lsp/client";
import { MissingFileError } from "../lsp/document-store";
import type { Clock } from "../lsp/readiness";
import type { HandleTimeouts, ServerHandle } from "../lsp/server-handle";
import type {
  EngineLocation,
  LanguageProvider,
  StructureOutline,
  StructureProvider,
} from "../providers/types";
import type { Runtime } from "../runtime";
import { type ArgSpec, validateArgs } from "./args";
import { type LoadBudget, SERVER_LOAD, SHELL_LOAD } from "./budget";
import { type DependentsResult, openDependents, scanTree } from "./dependents";
import {
  type EditedText,
  findMentions,
  findUnreadMentions,
  type MentionPattern,
  type MentionsResult,
  type UnreadMentions,
  type UnreadSearch,
} from "./mentions";
import {
  CANCELLED_TEXT,
  ImportingError,
  importStuckNote,
  unknownToolText,
  untrackedNote,
} from "./notes";
import { extname, join, type PathBase, resolve, shownPath } from "./paths";
import { type PositionInput, type Resolution, resolvePosition } from "./position";
import { type Lease, ProviderRegistry, type ServerPurpose } from "./registry";
import { realFilePath } from "./root-key";
import type { ProviderFound, ServerStatus, StatusSnapshot, StoppedStatus } from "./status";
import { anchorFile, type WarmResult, warmProjects } from "./workspace";
import { type FileWrite, type WriteResult, writeAll } from "./write-files";

export interface ToolResult {
  text: string;
  isError?: boolean;
  /**
   * The answer as data, for an in-process front end (the shell command). The MCP server sends
   * only `text`. Each tool that sets it exports its type.
   */
  data?: unknown;
}

/** What a tool gets after `ctx.server(file)`. */
export interface ServerAccess {
  handle: ServerHandle;
  provider: LanguageProvider;
  /** Real absolute path of the file (symlinks resolved), now open in the server. */
  path: string;
  /** Set when readiness hit its cap: elapsed ms. Use `warmingNote(ms)`. */
  warmingMs?: number;
  /**
   * Set when the server's import passed its ceiling without the ready signal: the note the
   * core adds to the answer. Results may be incomplete.
   */
  importStuck?: string;
  /** Text the server has for this file now (no BOM), and its LSP version. */
  text: string;
  version: number;
  /** Resolves a position on exactly this text. */
  locate(input: PositionInput): Resolution;
}

/**
 * A file of a structure-only language (see `StructureProvider`), read and parsed by groot, or
 * the one-line reason it got no structure (too large, minified).
 */
export type StructureAccess =
  | { path: string; text: string; outline: StructureOutline }
  | { path: string; refused: string };

/** No structure for a file over this size: a parse of 8 MB costs about 1 s and 160 MB. */
export const STRUCTURE_MAX_BYTES = 2 * 1024 * 1024;
/** No structure for a file whose lines are longer than this on average (minified). */
export const STRUCTURE_MAX_AVG_LINE = 1000;

/** A server for a whole workspace (no file given), with its projects warmed up. */
export interface WorkspaceAccess {
  handle: ServerHandle;
  provider: LanguageProvider;
  warm: WarmResult;
  /** Set when readiness hit its cap: elapsed ms. Use `warmingNote(ms)`. */
  warmingMs?: number;
  /** See `ServerAccess.importStuck`. */
  importStuck?: string;
}

export interface ToolContext {
  root: string;
  signal: AbortSignal;
  logger: Logger;
  /**
   * The server for a file, open and ready. With `purpose: "diagnostics"`, a tool whose answer
   * holds diagnostics gets the server the provider names for them (it may be a second server).
   */
  server(file: string, opts?: { purpose?: ServerPurpose }): Promise<ServerAccess>;
  /**
   * The structure of a file that only a structure-only language reads, from groot's own parse;
   * undefined when a language provider claims the file, or no structure provider does.
   */
  structure(file: string): Promise<StructureAccess | undefined>;
  /** Reads a UTF-8 file from disk without opening it in a server. Undefined if unreadable. */
  readText(path: string): Promise<string | undefined>;
  /** Decoded absolute path of a `file://` URI (compare paths, never URI strings). */
  fromFileUri(uri: string): string;
  toFileUri(path: string): string;
  /** Realpath of a path; the path itself when it cannot be resolved. */
  realpath(path: string): Promise<string>;
  /** What is at a path: a file, a directory, or nothing. */
  pathKind(path: string): Promise<"file" | "dir" | undefined>;
  /**
   * Runs a phase that must not be cut half-way (the disk write). Throws `CancelledError`
   * when the signal is already aborted. A cancel during the phase waits for it to end; the
   * tool then returns its own result, so the caller learns what was done. Only the core's
   * "cancelled" answer is held back: calls that take `signal` still abort inside the phase,
   * so the phase must not use them. After a phase that saw a cancel, return at once.
   */
  uncancellable<T>(phase: () => Promise<T>): Promise<T>;
  /** Creates a folder and its missing parents; returns the created folders, outermost first. */
  makeDirs(path: string): Promise<string[]>;
  /** Removes an empty folder (an error when not empty). */
  removeDir(path: string): Promise<void>;
  /** Replaces files all-or-nothing, after checking each against its snapshot. */
  writeFiles(files: readonly FileWrite[]): Promise<WriteResult>;
  /** Read-only view of this process and its servers. Starts nothing and is not a use. */
  status(): Promise<StatusSnapshot>;
  /** The engines of each language for the root, found on disk. Starts nothing. */
  found(): Promise<ProviderFound[]>;
  /**
   * One server per language that has source files in the root. Each has the files open that
   * a workspace-wide query needs (see `warmProjects`) and is ready, or warming at the cap.
   * `query` is the text searched for, when the warm-up may open files that hold it.
   */
  workspaces(query?: string): Promise<WorkspaceAccess[]>;
  /** Opens one file per dependent project of `identifier`, then waits for readiness (A5). */
  openDependents(handle: ServerHandle, identifier: string): Promise<DependentsResult>;
  /** True in a one-shot process (see `ToolCoreDeps.oneShot`). */
  readonly oneShot: boolean;
  /** Where printed paths start, for files of the server rooted at `root` (see `RunOptions.cwd`). */
  base(root: string): PathBase;
  /** A path of an argument (absolute, or relative to the workspace root) as it is printed. */
  shown(path: string): string;
  /**
   * Lines in the server's root that still use `needle`, outside the edited places. The files no
   * server reads are counted on `needle`, or on `unread` when given.
   */
  findMentions(
    handle: ServerHandle,
    needle: string | MentionPattern,
    edited: readonly EditedText[],
    unread?: UnreadSearch,
  ): Promise<MentionsResult>;
  /**
   * Text mentions of `needle` in the server's root in files that can use its code but that no
   * server reads (see `LanguageProvider.textOnlyExtensions`); undefined when there are none.
   */
  unreadMentions(
    handle: ServerHandle,
    needle: string | MentionPattern,
  ): Promise<UnreadMentions | undefined>;
}

export interface ToolSpec {
  name: string;
  args: readonly ArgSpec[];
  /**
   * What `ctx.server(file)` waits for. `project` (default): readiness of the server. `file`:
   * only the open file; the wait still happens on an importing server.
   */
  readiness?: "file" | "project";
  run(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult>;
}

export interface RunOptions {
  root: string;
  signal?: AbortSignal;
  /**
   * The working directory of the call, a real path: printed paths are relative to it, as the
   * agent types them. Not given: printed paths are relative to the root.
   */
  cwd?: string;
}

export interface ToolCoreDeps {
  runtime: Runtime;
  logger: Logger;
  providers: readonly LanguageProvider[];
  /** Languages groot reads only the structure of, with no server. */
  structures?: readonly StructureProvider[];
  /** The tool table. */
  tools: readonly ToolSpec[];
  idleMs?: number;
  /** See `RegistryDeps.restartBackoffMs`. */
  restartBackoffMs?: number;
  clock?: Clock;
  timeouts?: Partial<HandleTimeouts>;
  /** Server budget; see `RegistryDeps`. Missing = off. */
  maxServers?: number;
  memoryBudgetBytes?: number;
  minEvictIdleMs?: number;
  /**
   * True in a process that serves one call and exits (the shell command): it loads more per
   * call (`SHELL_LOAD`), and its notes name no repeat call, as a repeat starts a new process.
   */
  oneShot?: boolean;
  /** The groot version shown by `groot_status`. Default `?`. */
  version?: string;
}

export interface ToolCore {
  readonly tools: readonly ToolSpec[];
  /** Never throws: every failure comes back as `isError: true`. */
  run(name: string, args: unknown, opts: RunOptions): Promise<ToolResult>;
  dispose(): Promise<void>;
}

const never = new AbortController().signal;

/** How long a one-shot process waits for the type check of a file. */
export const ONE_SHOT_CHECK_MS = 30_000;

/**
 * What a call does with a server that was not ready at the end of its wait: a warming time, a
 * stuck-import note, or (still importing below the ceiling) an `ImportingError` that becomes
 * the answer.
 */
function notReady(
  handle: ServerHandle,
  waitedMs: number,
): { warmingMs?: number; importStuck?: string } {
  const importing = handle.importingMs();
  if (importing === undefined) return { warmingMs: waitedMs };
  if (handle.importStuck) return { importStuck: importStuckNote(handle.engineName, importing) };
  throw new ImportingError(handle.engineName, importing, handle.provider.readiness.capMs);
}

export function createToolCore(deps: ToolCoreDeps): ToolCore {
  const { logger, tools } = deps;
  const load: LoadBudget = deps.oneShot ? SHELL_LOAD : SERVER_LOAD;
  const registry = new ProviderRegistry({
    runtime: deps.runtime,
    logger,
    providers: deps.providers,
    ...(deps.structures ? { structures: deps.structures } : {}),
    ...(deps.idleMs !== undefined ? { idleMs: deps.idleMs } : {}),
    ...(deps.restartBackoffMs !== undefined ? { restartBackoffMs: deps.restartBackoffMs } : {}),
    ...(deps.clock ? { clock: deps.clock } : {}),
    // A one-shot process cannot answer later, so it waits longer for a type check.
    ...(deps.oneShot || deps.timeouts
      ? {
          timeouts: { ...(deps.oneShot ? { diagCapMs: ONE_SHOT_CHECK_MS } : {}), ...deps.timeouts },
        }
      : {}),
    ...(deps.maxServers !== undefined ? { maxServers: deps.maxServers } : {}),
    ...(deps.memoryBudgetBytes !== undefined ? { memoryBudgetBytes: deps.memoryBudgetBytes } : {}),
    ...(deps.minEvictIdleMs !== undefined ? { minEvictIdleMs: deps.minEvictIdleMs } : {}),
    maxDocs: load.maxDocs,
  });
  const table = new Map(tools.map((t) => [t.name, t]));

  async function status(): Promise<StatusSnapshot> {
    const now = registry.now();
    const entries = registry.snapshot();
    const infos = entries.map((e) => e.handle?.statusInfo());
    const pids = infos.flatMap((i) => (i?.pid !== undefined ? [i.pid] : []));
    const rss = await deps.runtime.processTreeRss(pids);
    const servers = entries.map((e, n): ServerStatus => {
      const info = infos[n];
      const base = {
        language: e.provider.id,
        root: e.keyRoot,
        ...(e.purpose ? { purpose: e.purpose } : {}),
      };
      if (!info) return { ...base, engine: e.engine, state: "starting", openDocs: 0 };
      const warmingMs = Math.max(0, Math.round(now - info.busySince));
      const state =
        info.state === "restarting"
          ? "restarting"
          : info.state === "running"
            ? info.importingMs !== undefined
              ? "importing"
              : info.ready || info.openDocs === 0
                ? "ready"
                : "warming"
            : "failed";
      const bytes = info.pid === undefined ? undefined : rss.get(info.pid);
      return {
        ...base,
        engine: info.engine,
        ...(info.detail ? { detail: info.detail } : {}),
        state,
        ...(state === "warming" ? { warmingMs } : {}),
        ...(info.importingMs !== undefined
          ? { importingMs: info.importingMs, importStuck: info.importStuck === true }
          : {}),
        ...(bytes !== undefined ? { rssBytes: bytes } : {}),
        openDocs: info.openDocs,
        ...(e.inFlight === 0 ? { idleMs: Math.max(0, Math.round(now - e.lastUsedAt)) } : {}),
      };
    });
    const stopped = registry.stopped().map(
      (r): StoppedStatus => ({
        language: r.provider.id,
        root: r.keyRoot,
        ...(r.purpose ? { purpose: r.purpose } : {}),
        engine: r.engine,
        ageMs: Math.max(0, Math.round(now - r.at)),
        reason: r.reason,
      }),
    );
    const home = deps.runtime.getEnv("HOME");
    return {
      version: deps.version ?? "?",
      pid: deps.runtime.pid,
      runtime: deps.runtime.name,
      runtimeVersion: deps.runtime.version,
      ...(home ? { home } : {}),
      servers,
      ...(stopped.length > 0 ? { stopped } : {}),
    };
  }

  async function foundEngines(root: string): Promise<ProviderFound[]> {
    const out: ProviderFound[] = [];
    for (const provider of deps.providers) {
      const ctx = { root, runtime: deps.runtime, logger };
      const engines = await provider.engines(ctx).catch(() => []);
      // Only engines that can tell where they are; a language without any is not listed.
      if (!engines.some((e) => e.locate)) continue;
      const list: ProviderFound["engines"] = [];
      let served = false;
      for (const e of engines) {
        if (!e.locate) continue;
        const name = e.name ?? e.id;
        const loc = await e.locate(ctx).catch(
          (err: unknown): EngineLocation => ({
            found: false,
            checked: [err instanceof Error ? err.message : String(err)],
          }),
        );
        if (!loc.found) list.push({ name, ...loc });
        else {
          list.push({ name, role: served ? "fallback" : "first", ...loc });
          served = true;
        }
      }
      out.push({
        label: provider.label,
        settings: [...(provider.envSettings ?? [])],
        engines: list,
      });
    }
    for (const s of deps.structures ?? []) {
      const { name, ...loc } = s.locate(deps.runtime);
      out.push({
        label: s.label,
        settings: [],
        structureOnly: true,
        engines: [loc.found ? { name, role: "parser", ...loc } : { name, ...loc }],
      });
    }
    return out;
  }

  async function run(name: string, rawArgs: unknown, opts: RunOptions): Promise<ToolResult> {
    const signal = opts.signal ?? never;
    const leases: Lease[] = [];
    let onAbort: (() => void) | undefined;
    let shielded = 0;
    /** Lines the core adds to the tool's answer (stuck imports, importing servers left out). */
    const callNotes = new Set<string>();
    /** Servers found importing in this call: one wait per call, not one per file. */
    const importingIn = new Map<ServerHandle, ImportingError>();
    /**
     * One git listing per root and call: the scans of one call (each provider, the dependents,
     * the mentions) all run before any write, so they share it.
     */
    const gitLists = new Map<string, Promise<string[] | undefined>>();
    const scanRuntime: Runtime = {
      ...deps.runtime,
      gitFileList: (root) => {
        let list = gitLists.get(root);
        if (!list) {
          list = deps.runtime.gitFileList(root);
          gitLists.set(root, list);
        }
        return list;
      },
    };
    /** The engine's step before a call, once per server and call. */
    const before = new Map<ServerHandle, Promise<void>>();
    const beforeCall = (handle: ServerHandle) => {
      const run =
        before.get(handle) ??
        handle.beforeCall().then((cap) => {
          if (cap !== undefined) callNotes.add(untrackedNote(cap));
        });
      before.set(handle, run);
      return run;
    };
    const readStructure = async (file: string): Promise<StructureAccess | undefined> => {
      const abs = resolve(opts.root, file);
      if (deps.providers.some((p) => p.languageIdFor(abs) !== undefined)) return undefined;
      const ext = extname(abs);
      const provider = deps.structures?.find((s) => s.extensions.includes(ext));
      if (!provider) return undefined;
      const path = await realFilePath(deps.runtime, abs);
      const st = await deps.runtime.stat(path).catch(() => null);
      const shown =
        opts.cwd === undefined ? file : shownPath({ cwd: opts.cwd, root: opts.root }, abs);
      if (!st) throw new Error(`file not found: ${shown}`);
      if (!st.isFile) throw new Error(`not a file: ${shown}`);
      if (st.size > STRUCTURE_MAX_BYTES) {
        const mb = (st.size / (1024 * 1024)).toFixed(1);
        return { path, refused: `no structure for a file over 2 MB (${mb} MB); read it in parts` };
      }
      const text = await deps.runtime.readFile(path);
      // A final line break starts no line.
      const lines = text.split(/\r\n|\r|\n/).length - (/[\r\n]$/.test(text) ? 1 : 0);
      if (text.length > STRUCTURE_MAX_AVG_LINE && text.length / lines > STRUCTURE_MAX_AVG_LINE) {
        const kb = Math.round(text.length / 1024);
        return {
          path,
          refused: `no structure for a minified file (${lines} line${lines === 1 ? "" : "s"}, ${kb} KB); read it in parts`,
        };
      }
      return { path, text, outline: await provider.outline(text, deps.runtime) };
    };
    const settle = (handle: ServerHandle, ready: { ready: boolean; ms: number }) => {
      try {
        const state = ready.ready ? {} : notReady(handle, ready.ms);
        if (state.importStuck) callNotes.add(state.importStuck);
        return state;
      } catch (e) {
        if (e instanceof ImportingError) importingIn.set(handle, e);
        throw e;
      }
    };
    try {
      const tool = table.get(name);
      if (!tool) return { text: unknownToolText(name, [...table.keys()]), isError: true };
      const checked = validateArgs(tool.args, rawArgs);
      if (!checked.ok) return { text: checked.error, isError: true };
      if (signal.aborted) return { text: CANCELLED_TEXT, isError: true };

      const ctx: ToolContext = {
        root: opts.root,
        signal,
        logger,
        structure: (file) => readStructure(file),
        readText: (path) => deps.runtime.readFile(path).catch(() => undefined),
        fromFileUri: (uri) => deps.runtime.fromFileUri(uri),
        toFileUri: (path) => deps.runtime.toFileUri(path),
        realpath: (path) => deps.runtime.realpath(path).catch(() => path),
        pathKind: async (path) => {
          const st = await deps.runtime.stat(path).catch(() => null);
          return st?.isDirectory ? "dir" : st ? "file" : undefined;
        },
        status,
        found: () => foundEngines(opts.root),
        async uncancellable(phase) {
          if (signal.aborted) throw new CancelledError();
          shielded++;
          try {
            return await phase();
          } finally {
            shielded--;
          }
        },
        writeFiles: (files) => writeAll(deps.runtime, files),
        openDependents: (handle, identifier) =>
          openDependents(scanRuntime, handle, identifier, signal, load.dependentFiles),
        oneShot: deps.oneShot === true,
        base: (root) => (opts.cwd === undefined ? root : { cwd: opts.cwd, root }),
        shown: (path) =>
          opts.cwd === undefined ? path : shownPath({ cwd: opts.cwd, root: opts.root }, path),
        findMentions: (handle, needle, edited, unread) =>
          findMentions(scanRuntime, handle.provider, handle.root, needle, edited, signal, unread),
        unreadMentions: (handle, needle) =>
          findUnreadMentions(scanRuntime, handle.provider, handle.root, needle, signal),
        makeDirs: (path) => deps.runtime.mkdir(path),
        removeDir: (path) => deps.runtime.rmdir(path),
        async workspaces(query) {
          const realRoot = await deps.runtime.realpath(opts.root);
          const found: WorkspaceAccess[] = [];
          let failure: unknown;
          let importing: ImportingError | undefined;
          const scans = [];
          for (const provider of deps.providers) {
            const scan = await scanTree(scanRuntime, provider, realRoot);
            const anchor = anchorFile(provider, scan);
            if (anchor !== undefined) scans.push({ provider, scan, anchor });
          }
          // Stray files of a language (a script in another language's repo) start no server
          // when another language has a project marker.
          const withProject = scans.filter((s) => s.scan.projectDirs.size > 0);
          for (const { provider, scan, anchor } of withProject.length > 0 ? withProject : scans) {
            try {
              const lease = await registry.acquire(opts.root, join(realRoot, anchor));
              leases.push(lease);
              await beforeCall(lease.handle);
              const warm = await warmProjects(
                lease.handle,
                scan,
                signal,
                query === undefined ? undefined : { runtime: deps.runtime, text: query },
                load.warmProjects,
              );
              // The warm-up waited already when it opened files; one wait per call is enough.
              const ready = warm.opened > 0 ? warm : await lease.handle.waitReady(signal);
              const state = settle(lease.handle, ready);
              found.push({ handle: lease.handle, provider: lease.provider, warm, ...state });
            } catch (e) {
              if (e instanceof CancelledError || signal.aborted) throw e;
              if (e instanceof ImportingError) {
                importing ??= e;
                callNotes.add(e.message);
                continue;
              }
              logger.warn(`workspace search: ${provider.id} failed: ${e}`);
              failure ??= e;
            }
          }
          if (found.length === 0 && importing) throw importing;
          if (found.length === 0 && failure !== undefined) throw failure;
          return found;
        },
        async server(file, how) {
          const lease = await registry.acquire(opts.root, file, how?.purpose);
          leases.push(lease);
          await beforeCall(lease.handle);
          // The server is rooted at a realpath, so documents are keyed by realpath too.
          const path = await realFilePath(deps.runtime, resolve(opts.root, file));
          const doc = await lease.handle.sync(path).catch((e: unknown) => {
            // Name the file as the agent gave it, not as a realpath.
            throw e instanceof MissingFileError ? new Error(`${e.reason}: ${ctx.shown(file)}`) : e;
          });
          const known = importingIn.get(lease.handle);
          if (known) throw known;
          const access = {
            handle: lease.handle,
            provider: lease.provider,
            path,
            text: doc.text,
            version: doc.version,
            locate: (input: PositionInput) => resolvePosition(doc.text, input),
          };
          // A file-level tool needs no project loading, but an importing server may not answer.
          if (tool.readiness === "file" && lease.handle.importingMs() === undefined) return access;
          return { ...access, ...settle(lease.handle, await lease.handle.waitReady(signal)) };
        },
      };

      // Listen before the tool starts, so an abort in its first steps is not missed.
      const aborted = new Promise<ToolResult>((res) => {
        // In an uncancellable phase the tool's own result is the answer.
        onAbort = () => {
          if (shielded === 0) res({ text: CANCELLED_TEXT, isError: true });
        };
        signal.addEventListener("abort", onAbort, { once: true });
      });
      const work = tool.run(ctx, checked.value);
      work.catch(() => {}); // an aborted run may still fail later; that is not unhandled
      const result = await Promise.race([work, aborted]);
      if (callNotes.size === 0 || result.text === CANCELLED_TEXT) return result;
      return { ...result, text: [result.text, ...callNotes].join("\n") };
    } catch (e) {
      if (e instanceof CancelledError) return { text: CANCELLED_TEXT, isError: true };
      // Not a failure: the server is importing, and the text says when to ask again.
      if (e instanceof ImportingError) return { text: e.message };
      const message = e instanceof Error ? e.message : String(e);
      logger.error(`tool ${name} failed: ${message}`);
      return { text: message, isError: true };
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
      for (const l of leases) l.release();
    }
  }

  return { tools, run, dispose: () => registry.dispose() };
}
