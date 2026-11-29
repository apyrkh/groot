import type { EngineContext } from "../types";

export interface TsPick {
  /** Absolute path of `lib/tsserver.js`. */
  tsserverPath: string;
  version: string;
  source: "workspace" | "bundled";
}

async function readVersion(ctx: EngineContext, pkgDir: string): Promise<string | undefined> {
  try {
    const raw = await ctx.runtime.readFile(`${pkgDir}/package.json`);
    const v = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof v === "string" ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Workspace TypeScript below 7 with `lib/tsserver.js`, else the bundled TypeScript 6.
 * Workspace TypeScript 7+ has no tsserver, so it logs one warning and falls back.
 */
export async function pickTypeScript(ctx: EngineContext): Promise<TsPick> {
  const { runtime, logger, root } = ctx;
  const wsDir = `${root}/node_modules/typescript`;
  const wsVersion = await readVersion(ctx, wsDir);
  const wsServer = `${wsDir}/lib/tsserver.js`;
  if (wsVersion !== undefined) {
    const major = Number.parseInt(wsVersion, 10);
    if (major >= 7) {
      logger.warn(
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
