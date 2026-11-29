#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createToolCore } from "./core/tool-core";
import { createLogger, parseLogLevel } from "./logger";
import { createRootResolver } from "./mcp/roots";
import { createServer } from "./mcp/server";
import { createTsProvider } from "./providers/ts";
import { detectRuntime } from "./runtime";
import { redirectConsoleToStderr } from "./stdio-guard";

const SHUTDOWN_CAP_MS = 5000;

const runtime = detectRuntime();
const logger = createLogger(runtime, parseLogLevel(runtime.getEnv("GROOT_LOG")));

redirectConsoleToStderr(runtime.createStderrConsole());

async function main(): Promise<void> {
  const provider = createTsProvider({
    engine: runtime.getEnv("GROOT_TS_ENGINE"),
    serverPath: runtime.getEnv("GROOT_TS_SERVER_PATH"),
    logger,
  });
  // Tool table is empty in this build; v0.1 tools arrive in later items.
  const core = createToolCore({ runtime, logger, providers: [provider], tools: [] });
  const server = createServer(core, (s) => createRootResolver(s, runtime, logger));

  let closing = false;
  const shutdown = (reason: string) => {
    if (closing) return;
    closing = true;
    logger.debug(`shutdown: ${reason}`);
    const work = Promise.allSettled([core.dispose(), server.close()]);
    const cap = new Promise<void>((r) => setTimeout(r, SHUTDOWN_CAP_MS));
    Promise.race([work, cap]).finally(() => runtime.exit(0));
  };
  runtime.onStdinClose(() => shutdown("stdin closed"));
  runtime.onSignal(() => shutdown("signal"));

  await server.connect(new StdioServerTransport());
  logger.info(`started on ${runtime.name}`);
}

main().catch((err: unknown) => {
  logger.error(`fatal: ${err instanceof Error ? err.message : String(err)}`);
  runtime.exit(1);
});
