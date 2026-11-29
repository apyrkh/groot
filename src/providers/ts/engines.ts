import { dirname } from "../../core/paths";
import type { LspDiagnostic } from "../../lsp/diagnostics";
import type { Runtime } from "../../runtime";
import type { DiagnosticsPullInput, Engine, EngineContext, EngineSetup } from "../types";
import { majorOf, pickTypeScript, readPackage, workspaceTypeScript } from "./typescript";

export type TsEngineId = "ts-ls" | "vtsls" | "tsgo";

interface Binary {
  command: string;
  /** Arguments before `--stdio` (the script, when started through the runtime). */
  prefix: string[];
}

interface EngineDef {
  id: TsEngineId;
  bin: string;
  install: string;
  /** Bundled package that provides the binary; vtsls has none. */
  bundledPackage?: string;
}

/** Binary order: override, project `.bin`, PATH, bundled. */
async function findBinary(
  def: EngineDef,
  ctx: EngineContext,
  override: string | undefined,
): Promise<Binary> {
  const { runtime, root } = ctx;
  const checked: string[] = [];
  if (override) {
    if (await runtime.exists(override)) return { command: override, prefix: [] };
    throw new Error(`GROOT_TS_SERVER_PATH does not exist: ${override}`);
  }
  checked.push("GROOT_TS_SERVER_PATH (unset)");
  const local = `${root}/node_modules/.bin/${def.bin}`;
  checked.push(`${root}/node_modules/.bin`);
  if (await runtime.exists(local)) return { command: local, prefix: [] };
  checked.push("PATH");
  const onPath = await runtime.which(def.bin);
  if (onPath) return { command: onPath, prefix: [] };
  if (def.bundledPackage) {
    checked.push("bundled");
    const dir = runtime.resolvePackageDir(def.bundledPackage);
    if (dir) {
      const script = await bundledScript(ctx, dir, def.bin);
      if (script) return { command: runtime.execPath, prefix: [script] };
    }
  }
  throw new Error(
    `${def.bin} not found (checked ${checked.join(", ")}). Install it: ${def.install}`,
  );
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
async function tsserverDiagnostics(input: DiagnosticsPullInput): Promise<LspDiagnostic[]> {
  const out: LspDiagnostic[] = [];
  for (const command of [
    "syntacticDiagnosticsSync",
    "semanticDiagnosticsSync",
    "suggestionDiagnosticsSync",
  ]) {
    const res = (await input.request("workspace/executeCommand", {
      command: "typescript.tsserverRequest",
      arguments: [command, { file: input.path }],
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
async function tsserverMayLag(input: DiagnosticsPullInput, runtime: Runtime): Promise<boolean> {
  const res = (await input.request("workspace/executeCommand", {
    command: "typescript.tsserverRequest",
    arguments: ["projectInfo", { file: input.path, needFileNameList: true }],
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
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findBinary(def, ctx, override);
      const ts = await pickTypeScript(ctx);
      return {
        statusDetail: `TS ${ts.version} (${ts.source})`,
        command: bin.command,
        args: [...bin.prefix, "--stdio"],
        initializationOptions: {
          hostInfo: "groot-mcp",
          tsserver: { path: ts.tsserverPath },
          // Keeps `{ x }` shorthand and re-export names valid on rename (`{ x: y }`).
          // lsp_rename starts at the declaration, so imports are renamed, not aliased.
          preferences: { providePrefixAndSuffixTextForRename: true },
        },
        configuration: () => null,
        pullDiagnostics: tsserverDiagnostics,
        diagnosticsMayLag: (input) => tsserverMayLag(input, ctx.runtime),
        onNotification(method, params) {
          if (method !== "$/typescriptVersion") return;
          const p = (params ?? {}) as { version?: string; source?: string };
          ctx.logger.info(`ts-ls reports typescript ${p.version ?? "?"} (${p.source ?? "?"})`);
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
        pullDiagnostics: tsserverDiagnostics,
        diagnosticsMayLag: (input) => tsserverMayLag(input, ctx.runtime),
      };
    },
  };
}

interface TsgoBinary extends Binary {
  version: string | undefined;
  source: "workspace" | "PATH" | "override";
}

/** Version of the `typescript` package that owns a `.../typescript/bin/tsc`, if it is one. */
async function tscPackageVersion(ctx: EngineContext, bin: string): Promise<string | undefined> {
  const real = await ctx.runtime.realpath(bin).catch(() => bin);
  const pkg = await readPackage(ctx, dirname(dirname(real)));
  return pkg.name === "typescript" ? pkg.version : undefined;
}

/**
 * `tsc` of TypeScript 7+: override, the root's `node_modules/typescript`, then `PATH`.
 * The workspace script runs under groot's own runtime; it replaces itself with the native
 * binary, so no `node` on PATH is needed.
 */
async function findTsgo(ctx: EngineContext, override: string | undefined): Promise<TsgoBinary> {
  const { runtime } = ctx;
  if (override) {
    if (!(await runtime.exists(override))) {
      throw new Error(`GROOT_TS_SERVER_PATH does not exist: ${override}`);
    }
    const version = await tscPackageVersion(ctx, override);
    return { command: override, prefix: [], version, source: "override" };
  }
  const ws = await workspaceTypeScript(ctx);
  const script = ws ? `${ws.dir}/bin/tsc` : undefined;
  if (ws && script && majorOf(ws.version) >= 7 && (await runtime.exists(script))) {
    return {
      command: runtime.execPath,
      prefix: [script],
      version: ws.version,
      source: "workspace",
    };
  }
  const onPath = await runtime.which("tsc");
  if (onPath) {
    const version = await tscPackageVersion(ctx, onPath);
    if (majorOf(version) >= 7) return { command: onPath, prefix: [], version, source: "PATH" };
  }
  throw new Error(
    `tsc of TypeScript 7 not found (checked ${ctx.root}/node_modules/typescript, PATH). Install it: npm i -D typescript@7`,
  );
}

/** Wait between tsgo diagnostics pulls; above its file watcher delay. */
export const TSGO_SETTLE_MS = 250;

/**
 * TypeScript 7 native server. It sends no progress and no push diagnostics for source files,
 * so readiness is the pull answer. Its own file watcher sees a disk edit about 100 ms late,
 * and groot cannot list its program files (no `projectInfo` file list), so diagnostics always
 * settle once more.
 */
function tsgo(override: string | undefined): Engine {
  return {
    id: "tsgo",
    name: "tsgo",
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findTsgo(ctx, override);
      ctx.logger.info(`typescript ${bin.version ?? "?"} (${bin.source}) for tsgo`);
      return {
        statusDetail: `TS ${bin.version ?? "?"} (${bin.source})`,
        command: bin.command,
        args: [...bin.prefix, "--lsp", "--stdio"],
        configuration: () => null,
        readiness: "pull-diagnostics",
        diagnosticsMayLag: async () => true,
        // Its watcher saw back-to-back disk edits about 145 ms late on macOS.
        diagnosticsSettleMs: TSGO_SETTLE_MS,
      };
    },
  };
}

export function createEngine(id: TsEngineId, serverPath: string | undefined): Engine {
  if (id === "tsgo") return tsgo(serverPath);
  return id === "vtsls" ? vtsls(serverPath) : tsLs(serverPath);
}
