import type { Logger } from "../logger";
import { CancelledError } from "../lsp/client";
import { MissingFileError } from "../lsp/document-store";
import { type Clock, systemClock } from "../lsp/readiness";
import type { HandleTimeouts, ServerHandle } from "../lsp/server-handle";
import type {
  ConfigLine,
  Engine,
  EngineLocation,
  ExtraRequest,
  ExtraServer,
  LanguageProvider,
  ModuleUses,
  StructureOutline,
  StructureProvider,
} from "../providers/types";
import type { Runtime } from "../runtime";
import { type ArgSpec, validateArgs } from "./args";
import { type LoadBudget, SERVER_LOAD, SHELL_LOAD } from "./budget";
import {
  type CallRuntime,
  type DependentsResult,
  openDependents,
  projectGroups,
  scanSources,
  type Uses,
} from "./dependents";
import { type ExtraAnswers, extraEntry, locateExtra, NO_EXTRA, startExtras } from "./extra-servers";
import { type FileGaps, fileGaps, unreadFiles } from "./gaps";
import { type LeftOut, leftOutRule } from "./ignored";
import {
  type EditedText,
  findMentions,
  findUnreadMentions,
  type MentionOptions,
  type MentionPattern,
  type MentionsResult,
  type UnreadMentions,
} from "./mentions";
import { CANCELLED_TEXT, unknownToolText } from "./notes";
import { extname, join, type PathBase, relative, resolve, shownPath } from "./paths";
import { type PositionInput, type Resolution, resolvePosition } from "./position";
import { type Lease, ProviderRegistry, type ServerPurpose } from "./registry";
import { realFilePath } from "./root-key";
import type {
  EngineFound,
  ProviderFound,
  ServerStatus,
  StatusSnapshot,
  StoppedStatus,
} from "./status";
import { hasLongLine, STRUCTURE_MAX_BYTES } from "./text-files";
import { anchorFile, type WarmResult, warmProjects } from "./workspace";
import { type FileWrite, type WriteResult, writeAll } from "./write-files";

export interface ToolResult {
  text: string;
  isError?: boolean;
  /**
   * The answer as data, for an in-process front end (the shell command). Each tool that sets it exports its type.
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
  /** Text the server has for this file now (no BOM), and its LSP version. */
  text: string;
  version: number;
  /** Resolves a position on exactly this text. */
  locate(input: PositionInput): Resolution;
  /**
   * Asks the extra servers started for this file (`server(file, { extra })`) with the request's
   * params; nothing when none was started.
   */
  askExtra(params: unknown): Promise<ExtraAnswers>;
}

/**
 * A file of a structure-only language (see `StructureProvider`), read and parsed by groot, or
 * why it got no structure: over `STRUCTURE_MAX_BYTES`, or a line over `LONG_LINE_CHARS`
 * (minified or bundled, the rule of `grep` and `at`).
 */
export type StructureAccess =
  | { path: string; text: string; outline: StructureOutline }
  | { path: string; refused: { large: number } | { longLine: true } };

/** A server for a whole workspace (no file given), with its projects warmed up. */
export interface WorkspaceAccess {
  handle: ServerHandle;
  provider: LanguageProvider;
  warm: WarmResult;
  /** Set when readiness hit its cap: elapsed ms. Use `warmingNote(ms)`. */
  warmingMs?: number;
}

export interface ToolContext {
  root: string;
  signal: AbortSignal;
  logger: Logger;
  /**
   * The server for a file, open and ready. With `purpose: "diagnostics"`, a tool whose answer
   * holds diagnostics gets the server the provider names for them (it may be a second server).
   */
  server(
    file: string,
    opts?: { purpose?: ServerPurpose; extra?: ExtraRequest },
  ): Promise<ServerAccess>;
  /**
   * The structure of a file that only a structure-only language reads, from groot's own parse;
   * undefined when a language provider claims the file, or no structure provider does.
   */
  structure(file: string): Promise<StructureAccess | undefined>;
  /** Reads a text file from disk without opening it in a server. Undefined if unreadable. */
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
  /**
   * Creates a folder and its missing parents; returns the created folders, outermost first. A
   * cancel then waits for the tool to end, so that the tool can remove them again.
   */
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
  /**
   * Opens one file per project that uses a symbol (see `Uses`), then waits for readiness. `before`:
   * the files that earlier steps for the same symbol opened.
   */
  openDependents(
    handle: ServerHandle,
    uses: string | Uses,
    before?: number,
  ): Promise<DependentsResult>;
  /** See `LanguageProvider.moduleUses`; undefined when the language cannot say. */
  moduleUses(
    handle: ServerHandle,
    path: string,
    asDefault?: boolean,
  ): Promise<ModuleUses | undefined>;
  /** See `LanguageProvider.configLines`: for the file at an absolute path. */
  configLines(handle: ServerHandle, path: string): Promise<ConfigLine[]>;
  /** What an answer about `name` may miss for the files alone: not read, or left out unknown. */
  fileGaps(handle: ServerHandle, name: string): Promise<FileGaps>;
  /** Which files are no source, for reads and for edits. */
  leftOut(handle: ServerHandle): Promise<LeftOut>;
  /** The group of files that the server loads together with an absolute path, as a key. */
  projectOf(handle: ServerHandle): Promise<(path: string) => string>;
  /** True in a one-shot process (see `ToolCoreDeps.oneShot`). */
  readonly oneShot: boolean;
  /** Where printed paths start, for files of the server rooted at `root` (see `RunOptions.cwd`). */
  base(root: string): PathBase;
  /** A path of an argument (absolute, or relative to the workspace root) as it is printed. */
  shown(path: string): string;
  /**
   * Lines in the server's root that still use `needle`, outside the edited places. The files no
   * server reads are counted on `needle`, or on `opts.unread` when given.
   */
  findMentions(
    handle: ServerHandle,
    needle: string | MentionPattern,
    edited: readonly EditedText[],
    opts?: MentionOptions,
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
   * only the open file.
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
  /** See `writeAll`. */
  beforeWrite?(temps: readonly string[]): Promise<boolean>;
}

export interface ToolCoreDeps {
  runtime: Runtime;
  logger: Logger;
  providers: readonly LanguageProvider[];
  /** Languages groot reads only the structure of, with no server. */
  structures?: readonly StructureProvider[];
  /** Known servers asked next to the language server for a request at a place. */
  extraServers?: readonly ExtraServer[];
  /** True when `GROOT_EXTRA_SERVERS=off`: none is looked up or started. */
  extraServersOff?: boolean;
  /** See `EXTRA_DEADLINE_MS`; for tests. */
  extraDeadlineMs?: number;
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
   * The process serves one call and exits (the shell command). Default true: it loads more per
   * call (`SHELL_LOAD`), and its notes name no repeat call, as a repeat starts a new process.
   * `false` is a long-lived process; no front end runs one.
   */
  oneShot?: boolean;
  /** Overrides the open documents per server of the load budget; for tests. */
  maxDocs?: number;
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
 * A one-shot process has printed its answer before it stops its servers, so a slow polite
 * stop only costs time. Past these deadlines the server is killed: the files of a rename or
 * a move are written by then, and the notices after the write are only for a server that
 * lives on. `typescript-language-server`'s `tsserver` children end with it.
 */
// Measured: `shutdown` is answered in 5-50 ms; tsgo took 1.02 s in about 1 of 55 runs.
export const ONE_SHOT_SHUTDOWN_MS = 250;
// The whole polite stop (shutdown answer and exit); then SIGKILL.
export const ONE_SHOT_EXIT_MS = 350;

export function createToolCore(deps: ToolCoreDeps): ToolCore {
  const { logger, tools } = deps;
  const oneShot = deps.oneShot ?? true;
  const load: LoadBudget = oneShot ? SHELL_LOAD : SERVER_LOAD;
  const registry = new ProviderRegistry({
    runtime: deps.runtime,
    logger,
    providers: deps.providers,
    ...(deps.structures ? { structures: deps.structures } : {}),
    ...(deps.idleMs !== undefined ? { idleMs: deps.idleMs } : {}),
    ...(deps.restartBackoffMs !== undefined ? { restartBackoffMs: deps.restartBackoffMs } : {}),
    ...(deps.clock ? { clock: deps.clock } : {}),
    // A one-shot process cannot answer later, so it waits longer for a type check.
    ...(oneShot || deps.timeouts
      ? {
          timeouts: {
            ...(oneShot
              ? {
                  diagCapMs: ONE_SHOT_CHECK_MS,
                  shutdownMs: ONE_SHOT_SHUTDOWN_MS,
                  exitMs: ONE_SHOT_EXIT_MS,
                }
              : {}),
            ...deps.timeouts,
          },
        }
      : {}),
    ...(deps.maxServers !== undefined ? { maxServers: deps.maxServers } : {}),
    ...(deps.memoryBudgetBytes !== undefined ? { memoryBudgetBytes: deps.memoryBudgetBytes } : {}),
    ...(deps.minEvictIdleMs !== undefined ? { minEvictIdleMs: deps.minEvictIdleMs } : {}),
    maxDocs: deps.maxDocs ?? load.maxDocs,
  });
  const table = new Map(tools.map((t) => [t.name, t]));
  const languageIdOf = (path: string) => {
    for (const p of deps.providers) {
      const id = p.languageIdFor(path);
      if (id !== undefined) return id;
    }
    return undefined;
  };
  const extras = (deps.extraServersOff ? [] : (deps.extraServers ?? [])).map((d) =>
    extraEntry(d, languageIdOf),
  );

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
            ? info.ready || info.openDocs === 0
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
        ...(bytes !== undefined ? { rssBytes: bytes } : {}),
        openDocs: info.openDocs,
        ...(e.inFlight === 0 ? { idleMs: Math.max(0, Math.round(now - e.lastUsedAt)) } : {}),
      };
    });
    const stopped = registry.stopped().map((r): StoppedStatus => ({
      language: r.provider.id,
      root: r.keyRoot,
      ...(r.purpose ? { purpose: r.purpose } : {}),
      engine: r.engine,
      ageMs: Math.max(0, Math.round(now - r.at)),
      reason: r.reason,
    }));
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
    // A thrown error is one `not found` line with its reason, not a missing language.
    const failed = (name: string, err: unknown) => ({
      name,
      found: false as const,
      checked: [],
      error:
        (err instanceof Error ? err.message : String(err)).split("\n")[0]?.trim() ||
        (err instanceof Error ? err.name : "error"),
    });
    for (const provider of deps.providers) {
      const ctx = { root, runtime: deps.runtime, logger };
      let engines: readonly Engine[];
      try {
        engines = await provider.engines(ctx);
      } catch (err) {
        out.push({
          label: provider.label,
          settings: [...(provider.envSettings ?? [])],
          engines: [failed("engines", err)],
        });
        continue;
      }
      // Only engines that can tell where they are; a language without any is not listed.
      if (!engines.some((e) => e.locate)) continue;
      const list: ProviderFound["engines"] = [];
      let served = false;
      for (const e of engines) {
        if (!e.locate) continue;
        const name = e.name ?? e.id;
        let loc: EngineLocation;
        try {
          loc = await e.locate(ctx);
        } catch (err) {
          list.push(failed(name, err));
          continue;
        }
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
      let engine: EngineFound;
      try {
        const { name, ...loc } = s.locate(deps.runtime);
        engine = loc.found ? { name, role: "parser", ...loc } : { name, ...loc };
      } catch (err) {
        engine = failed(s.id, err);
      }
      out.push({ label: s.label, settings: [], structureOnly: true, engines: [engine] });
    }
    for (const d of deps.extraServers ?? []) {
      const loc = await locateExtra({ root, runtime: deps.runtime }, d);
      out.push({
        label: d.label,
        settings: [],
        extra: { requests: [...d.requests], off: deps.extraServersOff === true },
        engines: [{ name: d.command, ...loc }],
      });
    }
    return out;
  }

  /** Files found readable: a command looks at the same ones in its name lookup and in its answer. */
  const readable = new Set<string>();

  async function run(name: string, rawArgs: unknown, opts: RunOptions): Promise<ToolResult> {
    const signal = opts.signal ?? never;
    const leases: Lease[] = [];
    /** Set when the call ended: a lease that comes later (an extra server) is released at once. */
    let ended = false;
    let onAbort: (() => void) | undefined;
    let shielded = 0;
    let madeDirs = false;
    /** The write phase has started: from here on the call is not repeated. */
    let writing = false;
    /** Engine switches of each server when this call got it. */
    const switches = new Map<ServerHandle, number>();
    const lend = (lease: Lease) => {
      leases.push(lease);
      if (!switches.has(lease.handle)) switches.set(lease.handle, lease.handle.switches);
    };
    /**
     * One git listing per root and call, and one scan of each kind: the scans of one call (each
     * provider, the dependents, the mentions) all run before any write, so they share them.
     */
    const gitLists = new Map<string, Promise<string[] | undefined>>();
    const scanRuntime: CallRuntime = {
      ...deps.runtime,
      scans: new Map(),
      isReadable: async (path) => {
        if (readable.has(path)) return true;
        const ok = await deps.runtime.isReadable(path);
        if (ok) readable.add(path);
        return ok;
      },
      readFile: async (path) => {
        const text = await deps.runtime.readFile(path);
        readable.add(path);
        return text;
      },
      gitFileList: (root) => {
        let list = gitLists.get(root);
        if (!list) {
          list = deps.runtime.gitFileList(root);
          gitLists.set(root, list);
        }
        return list;
      },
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
      if (st.size > STRUCTURE_MAX_BYTES) return { path, refused: { large: st.size } };
      const text = await deps.runtime.readFile(path);
      if (hasLongLine(text)) return { path, refused: { longLine: true } };
      return { path, text, outline: await provider.outline(text, deps.runtime) };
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
          writing = true;
          try {
            return await phase();
          } finally {
            shielded--;
          }
        },
        writeFiles: (files) => writeAll(deps.runtime, files, opts.beforeWrite),
        openDependents: (handle, uses, before) =>
          openDependents(scanRuntime, handle, uses, signal, load.dependentFiles, before),
        moduleUses: async ({ provider, root }, path, asDefault) =>
          provider.moduleUses?.(
            scanRuntime,
            root,
            await scanSources(scanRuntime, provider, root),
            relative(root, path),
            asDefault,
          ),
        configLines: async ({ provider, root }, path) =>
          (await provider.configLines?.(
            scanRuntime,
            root,
            await scanSources(scanRuntime, provider, root),
            relative(root, path),
          )) ?? [],
        fileGaps: ({ provider, root }, name) => fileGaps(scanRuntime, provider, root, name, signal),
        leftOut: async ({ provider, root }) =>
          leftOutRule(
            root,
            provider,
            (await scanSources(scanRuntime, provider, root)).buildSources,
          ),
        projectOf: async ({ provider, root }) => {
          const scan = await scanSources(scanRuntime, provider, root);
          const { keyOf } = await projectGroups(scanRuntime, provider, root, scan);
          return (path) => keyOf(relative(root, path));
        },
        oneShot,
        base: (root) => (opts.cwd === undefined ? root : { cwd: opts.cwd, root }),
        shown: (path) =>
          opts.cwd === undefined ? path : shownPath({ cwd: opts.cwd, root: opts.root }, path),
        findMentions: (handle, needle, edited, opts) =>
          findMentions(scanRuntime, handle.provider, handle.root, needle, edited, signal, opts),
        unreadMentions: (handle, needle) =>
          findUnreadMentions(scanRuntime, handle.provider, handle.root, needle, signal),
        makeDirs: (path) => {
          madeDirs = true;
          return deps.runtime.mkdir(path);
        },
        removeDir: (path) => deps.runtime.rmdir(path),
        async workspaces(query) {
          const realRoot = await deps.runtime.realpath(opts.root);
          const found: WorkspaceAccess[] = [];
          let failure: unknown;
          const scans = [];
          for (const provider of deps.providers) {
            const scan = await scanSources(scanRuntime, provider, realRoot);
            const anchor = anchorFile(provider, scan);
            if (anchor !== undefined) scans.push({ provider, scan, anchor });
          }
          // Stray files of a language (a script in another language's repo) start no server
          // when another language has a project marker.
          const withProject = scans.filter((s) => s.scan.projectDirs.size > 0);
          for (const { provider, scan, anchor } of withProject.length > 0 ? withProject : scans) {
            try {
              const lease = await registry.acquire(opts.root, join(realRoot, anchor));
              lend(lease);
              const warm = await warmProjects(
                lease.handle,
                scan,
                signal,
                query === undefined ? undefined : { runtime: scanRuntime, text: query },
                load.warmProjects,
              );
              // For the notes of the answer. After the warm-up, which reads most files itself.
              if (query !== undefined) unreadFiles(scanRuntime, realRoot, scan).catch(() => {});
              // The warm-up waited already when it opened files; one wait per call is enough.
              const ready = warm.opened > 0 ? warm : await lease.handle.waitReady(signal);
              found.push({
                handle: lease.handle,
                provider: lease.provider,
                warm,
                ...(ready.ready ? {} : { warmingMs: ready.ms }),
              });
            } catch (e) {
              if (e instanceof CancelledError || signal.aborted) throw e;
              logger.warn(`workspace search: ${provider.id} failed: ${e}`);
              failure ??= e;
            }
          }
          if (found.length === 0 && failure !== undefined) throw failure;
          return found;
        },
        async server(file, how) {
          const lease = await registry.acquire(opts.root, file, how?.purpose);
          lend(lease);
          // The server is rooted at a realpath, so documents are keyed by realpath too.
          const path = await realFilePath(deps.runtime, resolve(opts.root, file));
          const doc = await lease.handle.sync(path).catch((e: unknown) => {
            // Name the file as the agent gave it, not as a realpath.
            throw e instanceof MissingFileError ? new Error(`${e.reason}: ${ctx.shown(file)}`) : e;
          });
          // Extra servers start now, while the language server may still be loading.
          const askExtra =
            how?.extra && extras.length > 0 && !how.purpose
              ? startExtras({
                  registry,
                  runtime: deps.runtime,
                  logger,
                  clock: deps.clock ?? systemClock,
                  entries: extras,
                  request: how.extra,
                  root: lease.handle.root,
                  path,
                  text: doc.text,
                  signal,
                  onLease: (l) => (ended ? l.release() : leases.push(l)),
                  ...(deps.extraDeadlineMs !== undefined
                    ? { deadlineMs: deps.extraDeadlineMs }
                    : {}),
                })
              : async () => NO_EXTRA;
          const access = {
            handle: lease.handle,
            provider: lease.provider,
            path,
            text: doc.text,
            version: doc.version,
            locate: (input: PositionInput) => resolvePosition(doc.text, input),
            askExtra,
          };
          // A file-level tool needs no project loading.
          if (tool.readiness === "file") return access;
          const ready = await lease.handle.waitReady(signal);
          return ready.ready ? access : { ...access, warmingMs: ready.ms };
        },
      };

      // Listen before the tool starts, so an abort in its first steps is not missed.
      const aborted = new Promise<ToolResult>((res) => {
        // In an uncancellable phase the tool's own result is the answer.
        onAbort = () => {
          // With folders made, the tool ends soon too: its next request or phase is cancelled.
          if (shielded === 0 && !madeDirs) res({ text: CANCELLED_TEXT, isError: true });
        };
        signal.addEventListener("abort", onAbort, { once: true });
      });
      const attempt = async (): Promise<ToolResult> => {
        const first = await tool.run(ctx, checked.value).then(
          (result) => ({ result }),
          (error: unknown) => ({ error }),
        );
        // Looked at after a success too: a tool may drop the error of a request. Not only the
        // request is sent again: positions and loaded projects belong to the old server.
        const switched = [...switches].some(([handle, before]) => handle.switches > before);
        if (switched && !writing && !signal.aborted) return tool.run(ctx, checked.value);
        if ("error" in first) throw first.error;
        return first.result;
      };
      const work = attempt();
      work.catch(() => {}); // an aborted run may still fail later; that is not unhandled
      return await Promise.race([work, aborted]);
    } catch (e) {
      if (e instanceof CancelledError) return { text: CANCELLED_TEXT, isError: true };
      const message = e instanceof Error ? e.message : String(e);
      logger.error(`tool ${name} failed: ${message}`);
      return { text: message, isError: true };
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
      ended = true;
      for (const l of leases) l.release();
    }
  }

  return { tools, run, dispose: () => registry.dispose() };
}
