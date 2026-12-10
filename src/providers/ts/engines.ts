import { dirname } from "../../core/paths";
import type { LspDiagnostic } from "../../lsp/diagnostics";
import type { Runtime } from "../../runtime";
import { diskChangeNotifier } from "../disk-changes";
import type {
  DiagnosticsPullInput,
  Engine,
  EngineContext,
  EngineLocation,
  EngineSetup,
} from "../types";
import { configGuard } from "./config-guard";
import { samePathRewrite } from "./move-edits";
import { NAVTO_MAX_RESULTS, tsserverWorkspaceSymbols, vtslsWorkspaceSymbols } from "./navto";
import { tsgoTestConfigCheck, tsserverTestProjects } from "./test-project";
import {
  majorOf,
  pickTypeScript,
  readPackage,
  type TsSource,
  workspaceTypeScript,
} from "./typescript";

export type TsEngineId = "ts-ls" | "vtsls" | "tsgo";

interface Command {
  command: string;
  /** Arguments before `--stdio` (the script, when started through the runtime). */
  prefix: string[];
}

interface Binary extends Command {
  /** Where it came from: `env`, `project`, `PATH` or `bundled`. */
  source: string;
}

/** The file to show for a binary: the script when it runs under groot's own runtime. */
const binaryPath = (bin: Command) => bin.prefix[0] ?? bin.command;

interface EngineDef {
  id: TsEngineId;
  bin: string;
  install: string;
  /** Bundled package that provides the binary; vtsls has none. */
  bundledPackage?: string;
}

/** Binary order: override, project `.bin`, PATH, bundled. The places looked at when none is there. */
async function lookupBinary(
  def: EngineDef,
  ctx: EngineContext,
  override: string | undefined,
): Promise<Binary | { checked: string[] }> {
  const { runtime, root } = ctx;
  if (override) {
    return (await runtime.exists(override))
      ? { command: override, prefix: [], source: "env" }
      : { checked: [`GROOT_TS_SERVER_PATH=${override} (does not exist)`] };
  }
  const checked = ["GROOT_TS_SERVER_PATH (unset)"];
  const local = `${root}/node_modules/.bin/${def.bin}`;
  checked.push(`${root}/node_modules/.bin`);
  if (await runtime.exists(local)) return { command: local, prefix: [], source: "project" };
  checked.push("PATH");
  const onPath = await runtime.which(def.bin);
  if (onPath) return { command: onPath, prefix: [], source: "PATH" };
  if (def.bundledPackage) {
    checked.push("bundled");
    const dir = runtime.resolvePackageDir(def.bundledPackage);
    if (dir) {
      const script = await bundledScript(ctx, dir, def.bin);
      if (script) return { command: runtime.execPath, prefix: [script], source: "bundled" };
    }
  }
  return { checked };
}

async function findBinary(
  def: EngineDef,
  ctx: EngineContext,
  override: string | undefined,
): Promise<Binary> {
  const bin = await lookupBinary(def, ctx, override);
  if ("command" in bin) return bin;
  if (override) throw new Error(`GROOT_TS_SERVER_PATH does not exist: ${override}`);
  throw new Error(
    `${def.bin} not found (checked ${bin.checked.join(", ")}). Install it: ${def.install}`,
  );
}

/** `locate` of a language-server package engine (ts-ls, vtsls): the binary and the TypeScript it uses. */
async function locateServer(
  def: EngineDef,
  ctx: EngineContext,
  override: string | undefined,
): Promise<EngineLocation> {
  const bin = await lookupBinary(def, ctx, override);
  if (!("command" in bin)) {
    // A wrong override is not fixed by an install.
    return { found: false, checked: bin.checked, ...(override ? {} : { install: def.install }) };
  }
  // `prepare` needs a TypeScript too: without one the engine cannot start.
  let ts: Awaited<ReturnType<typeof pickTypeScript>>;
  try {
    ts = await pickTypeScript(ctx);
  } catch (err) {
    return { found: false, checked: [err instanceof Error ? err.message : String(err)] };
  }
  return {
    found: true,
    source: bin.source,
    path: binaryPath(bin),
    detail: `TS ${ts.version} (${ts.source})`,
  };
}

async function bundledScript(
  ctx: EngineContext,
  dir: string,
  bin: string,
): Promise<string | undefined> {
  try {
    const pkg = JSON.parse(await ctx.runtime.readFile(`${dir}/package.json`)) as {
      bin?: string | Record<string, string>;
    };
    const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[bin];
    return rel ? `${dir}/${rel.replace(/^\.\//, "")}` : undefined;
  } catch {
    return undefined;
  }
}

/** Reads `a.b.c` from a nested settings object. */
function getSection(settings: Record<string, unknown>, section: string | undefined): unknown {
  if (section === undefined) return settings;
  let cur: unknown = settings;
  for (const part of section.split(".")) {
    if (typeof cur !== "object" || cur === null || !(part in cur)) return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

interface TsDiagnostic {
  start: { line: number; offset: number };
  end: { line: number; offset: number };
  text: string;
  code?: number;
  category?: string;
}

const TS_CATEGORY_SEVERITY: Record<string, number> = {
  error: 1,
  warning: 2,
  message: 3,
  suggestion: 4,
};

/**
 * Diagnostics straight from tsserver (`typescript.tsserverRequest`). They answer for the
 * document state the server has now, so a clean file and an unchanged file need no wait.
 * The pushed ones carry no version and are skipped when a file stays clean.
 */
async function tsserverDiagnostics(
  input: DiagnosticsPullInput,
  projectFileName: string | undefined,
): Promise<LspDiagnostic[]> {
  const out: LspDiagnostic[] = [];
  for (const command of [
    "syntacticDiagnosticsSync",
    "semanticDiagnosticsSync",
    "suggestionDiagnosticsSync",
  ]) {
    const res = (await input.request("workspace/executeCommand", {
      command: "typescript.tsserverRequest",
      arguments: [command, { file: input.path, ...(projectFileName ? { projectFileName } : {}) }],
    })) as { success?: boolean; body?: TsDiagnostic[]; message?: string } | null;
    if (!res || res.success === false || !Array.isArray(res.body)) {
      throw new Error(res?.message ?? `${command} gave no result`);
    }
    for (const d of res.body) {
      out.push({
        range: {
          start: { line: d.start.line - 1, character: d.start.offset - 1 },
          end: { line: d.end.line - 1, character: d.end.offset - 1 },
        },
        severity: TS_CATEGORY_SEVERITY[d.category ?? "error"] ?? 1,
        ...(d.code !== undefined ? { code: d.code } : {}),
        source: "ts",
        message: d.text,
      });
    }
  }
  return out;
}

/** A program file changed this recently may not have reached tsserver's watcher yet. */
export const RECENT_EDIT_MS = 2000;
/** Beyond this many paths to stat, just re-pull. */
const MAX_LAG_STATS = 2000;

/**
 * tsserver learns of a disk edit to a file that is not open from its own watcher, about
 * 50-100 ms late. So the answer may lag only when a program file outside the open documents
 * (or a directory of a program file: a file created or deleted) changed just now. Files under
 * node_modules are not checked.
 */
async function tsserverMayLag(
  input: DiagnosticsPullInput,
  runtime: Runtime,
  projectFileName: string | undefined,
): Promise<boolean> {
  const res = (await input.request("workspace/executeCommand", {
    command: "typescript.tsserverRequest",
    arguments: [
      "projectInfo",
      {
        file: input.path,
        needFileNameList: true,
        ...(projectFileName ? { projectFileName } : {}),
      },
    ],
  })) as { success?: boolean; body?: { fileNames?: unknown } } | null;
  const names = res?.success === false ? undefined : res?.body?.fileNames;
  if (!Array.isArray(names)) return true;
  const paths = new Set<string>();
  for (const name of names) {
    if (typeof name !== "string" || name.includes("/node_modules/")) continue;
    paths.add(dirname(name));
    if (!input.isOpen(name)) paths.add(name);
  }
  if (paths.size > MAX_LAG_STATS) return true;
  const since = Date.now() - RECENT_EDIT_MS;
  const stats = await Promise.all([...paths].map((p) => runtime.stat(p).catch(() => null)));
  return stats.some((st) => !st || st.mtimeMs >= since);
}

/** Diagnostics straight from tsserver, a test-config file in its own project (see test-project). */
function tsserverPull(
  ctx: EngineContext,
  tsserverPath: string,
): Pick<EngineSetup, "pullDiagnostics" | "diagnosticsMayLag" | "diagnosticsCheck"> {
  const tests = tsserverTestProjects(ctx, tsserverPath);
  return {
    diagnosticsCheck: (input) => tests.check(input),
    pullDiagnostics: (input) => tsserverDiagnostics(input, tests.projectOf(input.path)),
    diagnosticsMayLag: (input) => tsserverMayLag(input, ctx.runtime, tests.projectOf(input.path)),
  };
}

function tsLs(override: string | undefined): Engine {
  const def: EngineDef = {
    id: "ts-ls",
    bin: "typescript-language-server",
    install: "npm i -D typescript-language-server",
    bundledPackage: "typescript-language-server",
  };
  return {
    id: def.id,
    name: def.bin,
    locate: (ctx) => locateServer(def, ctx, override),
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findBinary(def, ctx, override);
      const ts = await pickTypeScript(ctx);
      return {
        statusDetail: `TS ${ts.version} (${ts.source})`,
        command: bin.command,
        args: [...bin.prefix, "--stdio"],
        initializationOptions: {
          hostInfo: "groot",
          tsserver: { path: ts.tsserverPath },
          // Keeps `{ x }` shorthand and re-export names valid on rename (`{ x: y }`).
          // lsp_rename starts at the declaration, so imports are renamed, not aliased.
          preferences: { providePrefixAndSuffixTextForRename: true },
        },
        configuration: () => null,
        ...tsserverPull(ctx, ts.tsserverPath),
        // tsserver answers implementations from the declaring project only.
        implementationFromUseSites: true,
        callHierarchyPerProject: true,
        // navto searches the loaded projects only, and ts-ls asks it for the projects of its
        // most recently used file, so groot asks tsserver for all loaded projects instead.
        workspaceSymbolPerProject: true,
        workspaceSymbols: (query, request) => tsserverWorkspaceSymbols(ctx.runtime, query, request),
        workspaceSymbolCap: NAVTO_MAX_RESULTS,
        onNotification(method, params) {
          if (method !== "$/typescriptVersion") return undefined;
          const p = (params ?? {}) as { version?: string; source?: string };
          ctx.logger.info(`ts-ls reports typescript ${p.version ?? "?"} (${p.source ?? "?"})`);
          return undefined;
        },
      };
    },
  };
}

function vtsls(override: string | undefined): Engine {
  const def: EngineDef = {
    id: "vtsls",
    bin: "vtsls",
    install: "npm i -D @vtsls/language-server",
  };
  return {
    id: def.id,
    name: def.bin,
    locate: (ctx) => locateServer(def, ctx, override),
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findBinary(def, ctx, override);
      const ts = await pickTypeScript(ctx);
      const tsdk = ts.tsserverPath.replace(/\/tsserver\.js$/, "");
      const settings = {
        vtsls: { autoUseWorkspaceTsdk: false, typescript: { globalTsdk: tsdk } },
        typescript: { tsdk, preferences: { useAliasesForRenames: true } },
        javascript: {},
      };
      return {
        statusDetail: `TS ${ts.version} (${ts.source})`,
        command: bin.command,
        args: [...bin.prefix, "--stdio"],
        configuration: (section) => getSection(settings, section),
        ...tsserverPull(ctx, ts.tsserverPath),
        implementationFromUseSites: true,
        callHierarchyPerProject: true,
        // navto searches the loaded projects only; vtsls asks it for all of them (checked
        // with vtsls 0.3.0), so the standard request is enough once they are loaded.
        workspaceSymbolPerProject: true,
        workspaceSymbols: vtslsWorkspaceSymbols,
        // vtsls asks navto with maxResultCount 256, as VS Code does (checked in vtsls 0.3.0).
        workspaceSymbolCap: NAVTO_MAX_RESULTS,
      };
    },
  };
}

interface TsgoBinary extends Command {
  version: string | undefined;
  source: TsSource | "PATH" | "override";
}

/** The `typescript` package that owns a `.../typescript/bin/tsc`: its dir and version. */
async function tscPackage(
  ctx: EngineContext,
  bin: string,
): Promise<{ dir: string; version: string | undefined } | undefined> {
  const real = await ctx.runtime.realpath(bin).catch(() => bin);
  const dir = dirname(dirname(real));
  const pkg = await readPackage(ctx, dir);
  return pkg.name === "typescript" ? { dir, version: pkg.version } : undefined;
}

/**
 * The native binary of a TypeScript 7 package, `@typescript/typescript-<os>-<cpu>/lib/tsc`,
 * found the way Node resolves it from the package (also in a pnpm layout). Started
 * directly, it is one process that groot can stop; the `bin/tsc` script replaces itself
 * with it only on runtimes with `process.execve`, and else runs it as a child.
 */
async function nativeTsc(ctx: EngineContext, pkgDir: string): Promise<string | undefined> {
  const { runtime } = ctx;
  const exe = runtime.platform === "win32" ? "tsc.exe" : "tsc";
  const rel = `node_modules/@typescript/typescript-${runtime.platform}-${runtime.arch}/lib/${exe}`;
  let dir = await runtime.realpath(pkgDir).catch(() => pkgDir);
  for (;;) {
    const candidate = `${dir}/${rel}`;
    if (await runtime.exists(candidate)) return candidate;
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

/** The binary to start for the `tsc` of a TypeScript package: native, else the script. */
async function tscCommand(ctx: EngineContext, pkgDir: string, script: string): Promise<Command> {
  const native = await nativeTsc(ctx, pkgDir);
  if (native) return { command: native, prefix: [] };
  // The script under groot's own runtime: no `node` on PATH needed.
  return { command: ctx.runtime.execPath, prefix: [script] };
}

/**
 * `tsc` of TypeScript 7+: override, the workspace TypeScript, `PATH`, then the bundled one.
 * A `tsc` of a TypeScript package starts its native binary directly (see `nativeTsc`).
 */
async function findTsgo(ctx: EngineContext, override: string | undefined): Promise<TsgoBinary> {
  const found = await lookupTsgo(ctx, override);
  if ("command" in found) return found;
  if (override) throw new Error(`GROOT_TS_SERVER_PATH does not exist: ${override}`);
  throw new Error(
    `tsc of TypeScript 7 not found (checked ${found.checked.join(", ")}); reinstall @apyrkh/groot`,
  );
}

async function lookupTsgo(
  ctx: EngineContext,
  override: string | undefined,
): Promise<TsgoBinary | { checked: string[] }> {
  const { runtime } = ctx;
  if (override) {
    if (!(await runtime.exists(override))) {
      return { checked: [`GROOT_TS_SERVER_PATH=${override} (does not exist)`] };
    }
    const pkg = await tscPackage(ctx, override);
    const bin = pkg ? await tscCommand(ctx, pkg.dir, override) : { command: override, prefix: [] };
    return { ...bin, version: pkg?.version, source: "override" };
  }
  const ws = await workspaceTypeScript(ctx);
  const script = ws ? `${ws.dir}/bin/tsc` : undefined;
  if (ws && script && majorOf(ws.version) >= 7 && (await runtime.exists(script))) {
    return { ...(await tscCommand(ctx, ws.dir, script)), version: ws.version, source: ws.source };
  }
  const onPath = await runtime.which("tsc");
  if (onPath) {
    const pkg = await tscPackage(ctx, onPath);
    if (pkg && majorOf(pkg.version) >= 7) {
      return { ...(await tscCommand(ctx, pkg.dir, onPath)), version: pkg.version, source: "PATH" };
    }
  }
  const bundled = runtime.resolvePackageDir("typescript-7");
  if (bundled && (await runtime.exists(`${bundled}/bin/tsc`))) {
    const version = (await readPackage(ctx, bundled)).version;
    return {
      ...(await tscCommand(ctx, bundled, `${bundled}/bin/tsc`)),
      version,
      source: "bundled",
    };
  }
  return {
    checked: [`node_modules/typescript in and under ${ctx.root}`, "PATH", "bundled typescript-7"],
  };
}

/** Source word of `locate`: the same four words as the other engines. */
function tsgoSource(source: TsgoBinary["source"]): string {
  if (source === "override") return "env";
  return source.startsWith("workspace") ? source.replace("workspace", "project") : source;
}

/**
 * Files that can be in a TS program or change it (sources, declarations, tsconfig,
 * package.json). Dot dirs are skipped, as TypeScript's `**` wildcard skips them. Above the cap,
 * diagnostics settle with a fixed wait instead.
 */
export const TSGO_SCAN = {
  watched: (name: string) => /\.(?:[cm]?[jt]sx?|json)$/.test(name),
  skipped: new Set(["node_modules", "dist", "build", "coverage"]),
  maxFiles: 5000,
};

/** Wait between tsgo diagnostics pulls when the disk scan hit its cap; above its watcher delay. */
export const TSGO_SETTLE_MS = 250;

/**
 * TypeScript 7 native server. It sends no progress and no push diagnostics for source files,
 * so readiness is the pull answer. It learns of disk edits to files groot has not opened
 * from its own file watcher, about 150 ms late, so before each diagnostics pull groot sends
 * it the edits it found by a scan of the root (see `diskChangeNotifier`).
 */
function tsgo(override: string | undefined): Engine {
  return {
    id: "tsgo",
    name: "tsgo",
    async locate(ctx): Promise<EngineLocation> {
      const bin = await lookupTsgo(ctx, override);
      if (!("command" in bin)) {
        return {
          found: false,
          checked: bin.checked,
          ...(override ? {} : { install: "npm i -D typescript@7" }),
        };
      }
      return {
        found: true,
        source: tsgoSource(bin.source),
        path: binaryPath(bin),
        ...(bin.version ? { detail: `TS ${bin.version}` } : {}),
      };
    },
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findTsgo(ctx, override);
      ctx.logger.info(`typescript ${bin.version ?? "?"} (${bin.source}) for tsgo`);
      // A TS 6 config with an option TS 7 removed: tsgo may answer wrong, so ts-ls serves.
      const guard = configGuard(ctx);
      return {
        onNotification: guard.notice,
        checkStart: guard.checkStart,
        statusDetail: `TS ${bin.version ?? "?"} (${bin.source})`,
        command: bin.command,
        args: [...bin.prefix, "--lsp", "--stdio"],
        configuration: () => null,
        readiness: "pull-diagnostics",
        diagnosticsMayLag: diskChangeNotifier(ctx, TSGO_SCAN),
        diagnosticsCheck: (input) => tsgoTestConfigCheck(ctx, input),
        // Only for a root over the scan cap: its watcher saw back-to-back edits about 145 ms late.
        diagnosticsSettleMs: TSGO_SETTLE_MS,
        unrelatedMoveEdit: samePathRewrite,
        // tsgo searches the projects it has loaded: those of open files and, from a root
        // tsconfig, the ones it references (checked with tsgo 7.0.2). Which ones is not told.
        workspaceSymbolQueryProjects: true,
        // tsgo cuts `workspace/symbol` at 256 matches, as navto does (checked with tsgo 7.0.2).
        workspaceSymbolCap: TSGO_WORKSPACE_SYMBOL_CAP,
      };
    },
  };
}

/** Most matches one `workspace/symbol` answer of tsgo holds. */
const TSGO_WORKSPACE_SYMBOL_CAP = 256;

export function createEngine(id: TsEngineId, serverPath: string | undefined): Engine {
  if (id === "tsgo") return tsgo(serverPath);
  return id === "vtsls" ? vtsls(serverPath) : tsLs(serverPath);
}
