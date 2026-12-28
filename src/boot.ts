import pkg from "../package.json" with { type: "json" };
import { createToolCore, type ToolCore } from "./core/tool-core";
import type { Logger } from "./logger";
import { createTsProvider } from "./providers/ts";
import type { LanguageProvider, StructureProvider } from "./providers/types";
import { extraServers, webStructures } from "./providers/web";
import type { Runtime } from "./runtime";
import { allTools } from "./tools";

/** The providers and the tool core, for the shell front end. See `ToolCoreDeps.oneShot`. */
export function bootCore(
  runtime: Runtime,
  logger: Logger,
  oneShot = true,
): {
  core: ToolCore;
  providers: LanguageProvider[];
  structures: readonly StructureProvider[];
} {
  const providers = [
    createTsProvider({
      engine: runtime.getEnv("GROOT_TS_ENGINE"),
      serverPath: runtime.getEnv("GROOT_TS_SERVER_PATH"),
      logger,
    }),
  ];
  const core = createToolCore({
    runtime,
    logger,
    providers,
    structures: webStructures,
    extraServers,
    extraServersOff: runtime.getEnv("GROOT_EXTRA_SERVERS") === "off",
    tools: allTools,
    version: pkg.version,
    oneShot,
  });
  return { core, providers, structures: webStructures };
}
