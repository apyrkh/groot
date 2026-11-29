import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Logger } from "../logger";
import type { Runtime } from "../runtime";

export interface RootResolver {
  /** The workspace root for tool calls. */
  resolve(): Promise<string>;
}

/**
 * First `file://` root from MCP `roots/list` when the client declares the roots capability,
 * else the process working directory. The list is cached until `list_changed`.
 */
export function createRootResolver(server: Server, runtime: Runtime, logger: Logger): RootResolver {
  let cached: Promise<string | undefined> | undefined;

  server.setNotificationHandler(RootsListChangedNotificationSchema, async () => {
    cached = undefined;
  });

  async function fromClient(): Promise<string | undefined> {
    if (!server.getClientCapabilities()?.roots) return undefined;
    try {
      const { roots } = await server.listRoots();
      const first = roots.find((r) => r.uri.startsWith("file://"));
      return first ? runtime.fromFileUri(first.uri) : undefined;
    } catch (e) {
      logger.info(`roots/list failed, using the working directory: ${String(e)}`);
      throw e;
    }
  }

  return {
    async resolve() {
      if (!cached) {
        const p = fromClient();
        cached = p;
        // A failed roots/list is not cached: the next call asks again.
        p.catch(() => {
          if (cached === p) cached = undefined;
        });
      }
      return (await cached.catch(() => undefined)) ?? runtime.cwd();
    },
  };
}
