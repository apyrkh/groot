import { dirname, isInside, relative } from "../../core/paths";
import type { EngineContext } from "../types";

export interface TsPick {
  /** Absolute path of `lib/tsserver.js`. */
  tsserverPath: string;
  version: string;
  source: TsSource;
}

export interface PackageInfo {
  name?: string;
  version?: string;
}

/** `name` and `version` of the package in `pkgDir`; empty when it cannot be read. */
export async function readPackage(ctx: EngineContext, pkgDir: string): Promise<PackageInfo> {
  try {
    const raw = JSON.parse(await ctx.runtime.readFile(`${pkgDir}/package.json`)) as {
      name?: unknown;
      version?: unknown;
    };
    return {
      ...(typeof raw.name === "string" ? { name: raw.name } : {}),
      ...(typeof raw.version === "string" ? { version: raw.version } : {}),
    };
  } catch {
    return {};
  }
}

async function readVersion(ctx: EngineContext, pkgDir: string): Promise<string | undefined> {
  return (await readPackage(ctx, pkgDir)).version;
}

/** Major version of a semver string, or NaN. */
export function majorOf(version: string | undefined): number {
  return version === undefined ? Number.NaN : Number.parseInt(version, 10);
}

/** Where a TypeScript came from: the root's own, a nested package's, or groot's bundled one. */
export type TsSource = "workspace" | `workspace ${string}` | "bundled";

export interface WorkspaceTs {
  dir: string;
  version: string;
  /** `workspace` for the root's own, else `workspace <path relative to the root>`. */
  source: Exclude<TsSource, "bundled">;
}

/** Folders not searched for a nested TypeScript. */
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage"]);

/**
 * The first `node_modules/typescript` found from the folder of the file that started the
 * server up to the root (the root alone when there is no such file). When there is none,
 * the only one in a folder one or two levels below the root, if there is exactly one.
 */
export async function workspaceTypeScript(ctx: EngineContext): Promise<WorkspaceTs | undefined> {
  const { root, startFile } = ctx;
  let from = startFile !== undefined && isInside(startFile, root) ? dirname(startFile) : root;
  for (;;) {
    const found = await tsIn(ctx, from);
    if (found) return found;
    if (from === root) break;
    from = dirname(from);
  }
  // The start file may be outside every package (a root script): then a single nested
  // TypeScript is still a better guess than the bundled one.
  let only: WorkspaceTs | undefined;
  for (const a of await subdirs(ctx, root)) {
    for (const dir of [a, ...(await subdirs(ctx, a))]) {
      const found = await tsIn(ctx, dir);
      if (!found) continue;
      if (only) return undefined;
      only = found;
    }
  }
  return only;
}

async function tsIn(ctx: EngineContext, folder: string): Promise<WorkspaceTs | undefined> {
  const dir = `${folder}/node_modules/typescript`;
  const version = await readVersion(ctx, dir);
  if (version === undefined) return undefined;
  const source: WorkspaceTs["source"] =
    folder === ctx.root ? "workspace" : `workspace ${relative(ctx.root, dir)}`;
  return { dir, version, source };
}

async function subdirs(ctx: EngineContext, dir: string): Promise<string[]> {
  const entries = await ctx.runtime.readdir(dir).catch(() => []);
  return entries
    .filter((e) => e.isDirectory && !e.name.startsWith(".") && !SKIP_DIRS.has(e.name))
    .map((e) => `${dir}/${e.name}`);
}

/**
 * For ts-ls and vtsls: workspace TypeScript below 7 with `lib/tsserver.js`, else the bundled
 * TypeScript 6. Workspace TypeScript 7+ has no tsserver: one info line, then the bundled one
 * (only when ts-ls or vtsls was asked for, or as the tsgo fallback, which has its own warning).
 */
export async function pickTypeScript(ctx: EngineContext): Promise<TsPick> {
  const { runtime, logger } = ctx;
  const ws = await workspaceTypeScript(ctx);
  if (ws !== undefined) {
    const wsVersion = ws.version;
    const wsServer = `${ws.dir}/lib/tsserver.js`;
    if (majorOf(wsVersion) >= 7) {
      logger.info(
        `typescript ${wsVersion} (${ws.source}) has no tsserver; using the bundled TypeScript 6`,
      );
    } else if (await runtime.exists(wsServer)) {
      logger.info(`typescript ${wsVersion} (${ws.source})`);
      return { tsserverPath: wsServer, version: wsVersion, source: ws.source };
    }
  }
  const bundledDir = runtime.resolvePackageDir("typescript-6");
  if (!bundledDir) throw new Error("bundled typescript-6 not found; reinstall @apyrkh/groot");
  const version = (await readVersion(ctx, bundledDir)) ?? "6";
  logger.info(`typescript ${version} (bundled)`);
  return { tsserverPath: `${bundledDir}/lib/tsserver.js`, version, source: "bundled" };
}
