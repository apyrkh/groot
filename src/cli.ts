#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { bootCore } from "./boot";
import { presentProviders } from "./core/present";
import { createLogger, parseLogLevel } from "./logger";
import { createRootResolver } from "./mcp/roots";
import { createServer } from "./mcp/server";
import { detectRuntime } from "./runtime";
import { shellDeps } from "./shell/deps";
import { redirectConsoleToStderr } from "./stdio-guard";

const SHUTDOWN_CAP_MS = 5000;

const runtime = detectRuntime();
const logger = createLogger(runtime, parseLogLevel(runtime.getEnv("GROOT_LOG")));

redirectConsoleToStderr(runtime.createStderrConsole());

async function main(): Promise<void> {
  const { core, providers, structures } = bootCore(runtime, logger);
  const server = createServer({
    core,
    makeRoots: (s) => createRootResolver(s, runtime, logger),
    shell: (cwd) => shellDeps(runtime, core, providers, cwd, structures),
    realpath: (p) => runtime.realpath(p).catch(() => p),
    active: await presentProviders(runtime, runtime.cwd(), providers),
  });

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
