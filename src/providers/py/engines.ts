import { dirname } from "../../core/paths";
import { getSection } from "../config-files";
import type { Engine, EngineContext, EngineSetup, FileMoveInput } from "../types";

export type PyEngineId = "basedpyright" | "pyright";

/** Engines in the order they are tried: basedpyright also answers implementations. */
const ORDER: readonly PyEngineId[] = ["basedpyright", "pyright"];

interface Found {
  /** Path as found (venv script, `.bin` link, PATH entry or override). */
  bin: string;
  source: "override" | "venv" | "node_modules" | "PATH";
}

/** Directories of a project virtual environment that hold scripts. */
const VENV_BIN = [".venv/bin", "venv/bin"];

/** Binary order: override, project venv, `node_modules/.bin`, PATH. No bundled copy. */
async function find(
  ctx: EngineContext,
  id: PyEngineId,
  override: string | undefined,
): Promise<Found | undefined> {
  const { runtime, root } = ctx;
  if (override) return { bin: override, source: "override" };
  const name = `${id}-langserver`;
  for (const dir of VENV_BIN) {
    const bin = `${root}/${dir}/${name}`;
    if ((await runtime.exists(bin)) && (await ownedBy(ctx, id, bin)))
      return { bin, source: "venv" };
  }
  const link = `${root}/node_modules/.bin/${name}`;
  if (await runtime.exists(link)) {
    const real = await runtime.realpath(link).catch(() => link);
    if (real.endsWith(".js")) {
      if (await ownedBy(ctx, id, link)) return { bin: link, source: "node_modules" };
    } else {
      // A shell shim (pnpm, cmd-shim) needs `node` on PATH: start the package's script instead.
      const script = await packageScript(ctx, id, name);
      if (script) return { bin: script, source: "node_modules" };
    }
  }
  const onPath = await runtime.which(name);
  return onPath && (await ownedBy(ctx, id, onPath)) ? { bin: onPath, source: "PATH" } : undefined;
}

/**
 * False for a script that belongs to the other server: the `basedpyright` package also
 * installs a `pyright-langserver` link, which must not pass as pyright.
 */
async function ownedBy(ctx: EngineContext, id: PyEngineId, bin: string): Promise<boolean> {
  const real = await ctx.runtime.realpath(bin).catch(() => bin);
  if (!real.endsWith(".js")) return true;
  try {
    const pkg = JSON.parse(await ctx.runtime.readFile(`${dirname(real)}/package.json`)) as {
      name?: unknown;
    };
    return pkg.name === id;
  } catch {
    return true;
  }
}

/** The `bin` script `name` of the npm package `id` in the root's `node_modules`. */
async function packageScript(
  ctx: EngineContext,
  id: PyEngineId,
  name: string,
): Promise<string | undefined> {
  const dir = `${ctx.root}/node_modules/${id}`;
  try {
    const pkg = JSON.parse(await ctx.runtime.readFile(`${dir}/package.json`)) as {
      bin?: unknown;
    };
    const rel = (pkg.bin as Record<string, unknown> | undefined)?.[name];
    if (typeof rel !== "string") return undefined;
    const script = `${dir}/${rel.replace(/^\.\//, "")}`;
    return (await ctx.runtime.exists(script)) ? script : undefined;
  } catch {
    return undefined;
  }
}

/** `python` of the project venv, so imports of installed packages resolve. */
async function venvPython(ctx: EngineContext): Promise<string | undefined> {
  for (const dir of VENV_BIN) {
    const py = `${ctx.root}/${dir}/python`;
    if (await ctx.runtime.exists(py)) return py;
  }
  return undefined;
}

/** Version of the installed server: an npm package next to the script, or a pip dist-info. */
async function versionOf(
  ctx: EngineContext,
  id: PyEngineId,
  real: string,
): Promise<string | undefined> {
  const { runtime } = ctx;
  try {
    if (real.endsWith(".js")) {
      const pkg = JSON.parse(await runtime.readFile(`${dirname(real)}/package.json`)) as {
        version?: unknown;
      };
      return typeof pkg.version === "string" ? pkg.version : undefined;
    }
    // venv layout: <env>/bin/<script> and <env>/lib/python3.x/site-packages/<id>-<ver>.dist-info
    const lib = `${dirname(dirname(real))}/lib`;
    for (const py of await runtime.readdir(lib)) {
      if (!py.isDirectory || !py.name.startsWith("python")) continue;
      const site = `${lib}/${py.name}/site-packages`;
      const hit = (await runtime.readdir(site).catch(() => [])).find(
        (e) => e.name.startsWith(`${id}-`) && e.name.endsWith(".dist-info"),
      );
      if (hit) return hit.name.slice(id.length + 1, -".dist-info".length);
    }
  } catch {
    // the version is only shown in groot_status
  }
  return undefined;
}

/**
 * Engine of an override path: the npm package that owns the script (the `basedpyright` package
 * also has a `pyright-langserver` link), else a guess from the file name.
 */
async function idFromPath(ctx: EngineContext, path: string): Promise<PyEngineId> {
  const real = await ctx.runtime.realpath(path).catch(() => path);
  if (real.endsWith(".js")) {
    try {
      const pkg = JSON.parse(await ctx.runtime.readFile(`${dirname(real)}/package.json`)) as {
        name?: unknown;
      };
      if (pkg.name === "basedpyright" || pkg.name === "pyright") return pkg.name;
    } catch {
      // fall back to the file name
    }
  }
  const base = path.slice(path.lastIndexOf("/") + 1);
  return base.startsWith("based") ? "basedpyright" : "pyright";
}

/**
 * basedpyright answers a move to another folder with wrong edits. Its `willRenameFiles`
 * handler replaces only the last module name (`pkg.util.mathx` to `pkg.util.summ` for a move
 * to `pkg/lib/summ.py`) and has no code path for a changed package. Same on flat, `src/` and
 * namespace layouts, and on every request variant tried (spike S10, up to 1.40.2).
 */
export async function basedpyrightMoveCheck(input: FileMoveInput): Promise<string | undefined> {
  if (dirname(input.from) === dirname(input.to)) return undefined;
  return "basedpyright cannot update imports for a move to another folder: its edit renames only the last module name and keeps the old package path (https://github.com/DetachHead/basedpyright). Rename the file in place with lsp_move_file, or move it by hand and run lsp_diagnostics on the importers";
}

function engineFor(id: PyEngineId, found: Found): Engine {
  return {
    id,
    name: id,
    async prepare(ctx): Promise<EngineSetup> {
      if (found.source === "override" && !(await ctx.runtime.exists(found.bin))) {
        throw new Error(`GROOT_PY_SERVER_PATH does not exist: ${found.bin}`);
      }
      const real = await ctx.runtime.realpath(found.bin).catch(() => found.bin);
      const version = await versionOf(ctx, id, real);
      const python = await venvPython(ctx);
      ctx.logger.info(`${id} ${version ?? "?"} (${found.source})`);
      // An npm script runs under groot's own runtime, so no `node` on PATH is needed.
      const js = real.endsWith(".js");
      // The server reads a missing `autoSearchPaths` in a sent `analysis` section as false, so
      // `src/` would be no import root and `import pkg` in tests/ would not resolve.
      const analysis = {
        diagnosticMode: "workspace",
        typeCheckingMode: "standard",
        autoSearchPaths: true,
      };
      const settings: Record<string, unknown> = {
        python: { ...(python ? { pythonPath: python } : {}), analysis },
        [id]: { analysis },
      };
      return {
        statusDetail: `${version ?? "?"} (${found.source})`,
        command: js ? ctx.runtime.execPath : found.bin,
        args: js ? [real, "--stdio"] : ["--stdio"],
        configuration: (section) => getSection(settings, section),
        // "Finding references" and "Finding implementations": one request each.
        ignoreProgress: (title) => title?.startsWith("Finding ") === true,
        ...(id === "basedpyright" ? { checkFileMove: basedpyrightMoveCheck } : {}),
      };
    },
  };
}

/** An engine whose start explains how to install a server, for a project that has none. */
function missing(asked: PyEngineId | undefined): Engine {
  const want = asked ?? "basedpyright";
  return {
    id: want,
    name: want,
    prepare(ctx): Promise<EngineSetup> {
      return Promise.reject(
        new Error(
          `no Python language server found (checked ${ctx.root}/.venv/bin, ${ctx.root}/venv/bin, node_modules/.bin, PATH). Install it: pip install ${want} (or npm i -D ${want})`,
        ),
      );
    },
  };
}

/**
 * The engines to start for a root. The override (`GROOT_PY_SERVER_PATH`) is the only one when
 * set; else the asked engine (`GROOT_PY_ENGINE`), else every installed one, basedpyright first.
 */
export async function createPyEngines(
  ctx: EngineContext,
  asked: PyEngineId | undefined,
  override: string | undefined,
): Promise<Engine[]> {
  if (override) {
    const id = asked ?? (await idFromPath(ctx, override));
    const found = await find(ctx, id, override);
    return found ? [engineFor(id, found)] : [missing(asked)];
  }
  const out: Engine[] = [];
  for (const id of asked ? [asked] : ORDER) {
    const found = await find(ctx, id, undefined);
    if (found) out.push(engineFor(id, found));
  }
  return out.length > 0 ? out : [missing(asked)];
}
