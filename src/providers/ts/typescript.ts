import { dirname, isInside, relative } from "../../core/paths";
import type { EngineContext } from "../types";

export interface TsPick {
  /** Absolute path of `lib/tsserver.js`. */
  tsserverPath: string;
  version: string;
  /** `workspace`, `workspace <relative path>` for a nested package, or `bundled`. */
  source: string;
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

/**
 * The first `node_modules/typescript` found from the folder of the file that started the
 * server up to the root (the root alone when there is no such file). `source` is `workspace`
 * for the root's own, else `workspace <path relative to the root>`.
 */
export async function workspaceTypeScript(
  ctx: EngineContext,
): Promise<{ dir: string; version: string; source: string } | undefined> {
  const { root, startFile } = ctx;
  let from = startFile !== undefined && isInside(startFile, root) ? dirname(startFile) : root;
  for (;;) {
    const dir = `${from}/node_modules/typescript`;
    const version = await readVersion(ctx, dir);
    if (version !== undefined) {
      return {
        dir,
        version,
        source: from === root ? "workspace" : `workspace ${relative(root, dir)}`,
      };
    }
    if (from === root) return undefined;
    from = dirname(from);
  }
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
        `workspace typescript ${wsVersion} has no tsserver; using the bundled TypeScript 6`,
      );
    } else if (await runtime.exists(wsServer)) {
      logger.info(`typescript ${wsVersion} (${ws.source})`);
      return { tsserverPath: wsServer, version: wsVersion, source: ws.source };
    }
  }
  const bundledDir = runtime.resolvePackageDir("typescript-6");
  if (!bundledDir) throw new Error("bundled typescript-6 not found; reinstall groot-mcp");
  const version = (await readVersion(ctx, bundledDir)) ?? "6";
  logger.info(`typescript ${version} (bundled)`);
  return { tsserverPath: `${bundledDir}/lib/tsserver.js`, version, source: "bundled" };
}
