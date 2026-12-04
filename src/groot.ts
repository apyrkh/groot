#!/usr/bin/env node
import pkg from "../package.json" with { type: "json" };
import { bootCore } from "./boot";
import { createLogger, type Logger, parseLogLevel } from "./logger";
import { detectRuntime } from "./runtime";
import { runShell } from "./shell/shell";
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
  const { core, providers } = bootCore(runtime, logger);
  try {
    const out = await runShell(
      {
        core,
        cwd: runtime.cwd(),
        version: pkg.version,
        exists: (p) => runtime.exists(p),
        readText: (p) => runtime.readFile(p).catch(() => undefined),
        identifierChars: (p) => providers.find((v) => v.languageIdFor(p))?.identifierChars,
        isSourceFile: (p) => providers.some((v) => v.languageIdFor(p) !== undefined),
        realpath: (p) => runtime.realpath(p).catch(() => p),
      },
      runtime.argv,
    );
    if (out.stdout) await runtime.writeStdout(out.stdout);
    // One prefixed line per error: a call with several targets may have several.
    if (out.stderr)
      runtime.writeStderr(
        out.stderr
          .split("\n")
          .map((l) => `groot: ${l}\n`)
          .join(""),
      );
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
