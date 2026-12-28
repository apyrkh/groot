#!/usr/bin/env node
import { bootCore } from "./boot";
import { createLogger, type Logger, parseLogLevel } from "./logger";
import { detectRuntime } from "./runtime";
import { shellDeps } from "./shell/deps";
import { runShell, stderrText } from "./shell/shell";
import { redirectConsoleToStderr } from "./stdio-guard";

/** Most time spent stopping the language servers before the process exits anyway. */
const SHUTDOWN_CAP_MS = 3000;

const runtime = detectRuntime();
// Off unless GROOT_LOG is set: an error is one line on stderr, and the agent reads it.
const level = runtime.getEnv("GROOT_LOG");
const silent: Logger = { error() {}, warn() {}, info() {}, debug() {} };
const logger = level ? createLogger(runtime, parseLogLevel(level)) : silent;
redirectConsoleToStderr(runtime.createStderrConsole());

async function main(): Promise<number> {
  const { core, providers, structures } = bootCore(runtime, logger);
  try {
    const cwd = await runtime.realpath(runtime.cwd()).catch(() => runtime.cwd());
    const home = runtime.getEnv("HOME");
    const deps = {
      ...shellDeps(runtime, core, providers, cwd, structures),
      ...(home ? { home: await runtime.realpath(home).catch(() => home) } : {}),
      // Never undone: a signal while the answer is printed must not cut it.
      onSignal: runtime.onSignal,
    };
    const out = await runShell(deps, runtime.argv);
    if (out.stdout) await runtime.writeStdout(out.stdout);
    // One prefixed line per error line: a call with several targets may have several.
    if (out.stderr) runtime.writeStderr(stderrText(out));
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
