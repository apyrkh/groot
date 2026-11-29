import type { EngineContext } from "../types";

export interface TsPick {
  /** Absolute path of `lib/tsserver.js`. */
  tsserverPath: string;
  version: string;
  source: "workspace" | "bundled";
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

/** The root's own `node_modules/typescript` directory and version, if it has one. */
export async function workspaceTypeScript(
  ctx: EngineContext,
): Promise<{ dir: string; version: string } | undefined> {
  const dir = `${ctx.root}/node_modules/typescript`;
  const version = await readVersion(ctx, dir);
  return version === undefined ? undefined : { dir, version };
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
      logger.info(`typescript ${wsVersion} (workspace)`);
      return { tsserverPath: wsServer, version: wsVersion, source: "workspace" };
    }
  }
  const bundledDir = runtime.resolvePackageDir("typescript-6");
  if (!bundledDir) throw new Error("bundled typescript-6 not found; reinstall groot-mcp");
  const version = (await readVersion(ctx, bundledDir)) ?? "6";
  logger.info(`typescript ${version} (bundled)`);
  return { tsserverPath: `${bundledDir}/lib/tsserver.js`, version, source: "bundled" };
}
