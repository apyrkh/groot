import pkg from "../package.json" with { type: "json" };
import { parseServerLimits } from "./core/budget";
import { createToolCore, type ToolCore } from "./core/tool-core";
import type { Logger } from "./logger";
import { createJavaProvider } from "./providers/java";
import { createPyProvider } from "./providers/py";
import { createTsProvider } from "./providers/ts";
import type { LanguageProvider, StructureProvider } from "./providers/types";
import { webStructures } from "./providers/web";
import type { Runtime } from "./runtime";
import { allTools } from "./tools";

/** The providers and the tool core, shared by the MCP server and the shell front end. */
export function bootCore(
  runtime: Runtime,
  logger: Logger,
  oneShot = false,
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
    createPyProvider({
      engine: runtime.getEnv("GROOT_PY_ENGINE"),
      serverPath: runtime.getEnv("GROOT_PY_SERVER_PATH"),
      logger,
    }),
    createJavaProvider({
      serverPath: runtime.getEnv("GROOT_JDTLS_PATH"),
      javaHome: runtime.getEnv("GROOT_JAVA_HOME"),
      logger,
    }),
  ];
  const limits = parseServerLimits(
    {
      maxServers: runtime.getEnv("GROOT_MAX_SERVERS"),
      memoryMb: runtime.getEnv("GROOT_MEMORY_MB"),
    },
    runtime.totalMemoryBytes,
    logger,
  );
  const core = createToolCore({
    runtime,
    logger,
    providers,
    structures: webStructures,
    tools: allTools,
    version: pkg.version,
    ...(oneShot ? { oneShot } : {}),
    ...limits,
  });
  return { core, providers, structures: webStructures };
}
