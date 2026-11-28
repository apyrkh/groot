#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createLogger, parseLogLevel } from "./logger";
import { detectRuntime } from "./runtime";
import { createServer } from "./server";
import { redirectConsoleToStderr } from "./stdio-guard";

const runtime = detectRuntime();
const logger = createLogger(runtime, parseLogLevel(runtime.getEnv("GROOT_LOG")));

redirectConsoleToStderr(runtime.createStderrConsole());

async function main(): Promise<void> {
  const server = createServer();
  let closing = false;
  const shutdown = (reason: string) => {
    if (closing) return;
    closing = true;
    logger.debug(`shutdown: ${reason}`);
    server.close().finally(() => runtime.exit(0));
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
