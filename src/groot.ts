#!/usr/bin/env node
import { bootCore } from "./boot";
import { createLogger, parseLogLevel } from "./logger";
import { detectRuntime } from "./runtime";
import { runShell } from "./shell/shell";
import { redirectConsoleToStderr } from "./stdio-guard";

/** Most time spent stopping the language servers before the process exits anyway. */
const SHUTDOWN_CAP_MS = 3000;

const runtime = detectRuntime();
// Quiet by default: an agent reads stderr together with the answer.
const logger = createLogger(runtime, parseLogLevel(runtime.getEnv("GROOT_LOG") ?? "error"));
redirectConsoleToStderr(runtime.createStderrConsole());

async function main(): Promise<number> {
  const { core } = bootCore(runtime, logger);
  try {
    const out = await runShell(
      {
        core,
        cwd: runtime.cwd(),
        exists: (p) => runtime.exists(p),
        readText: (p) => runtime.readFile(p).catch(() => undefined),
      },
      runtime.argv,
    );
    if (out.stdout) await runtime.writeStdout(out.stdout);
    if (out.stderr) runtime.writeStderr(`groot: ${out.stderr}\n`);
    return out.code;
  } finally {
    const cap = new Promise<void>((r) => setTimeout(r, SHUTDOWN_CAP_MS));
    await Promise.race([core.dispose().catch(() => {}), cap]);
  }
}

main().then(
  (code) => runtime.exit(code),
  (err: unknown) => {
    runtime.writeStderr(`groot: ${err instanceof Error ? err.message : String(err)}\n`);
    runtime.exit(1);
  },
);
