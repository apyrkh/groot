import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createLogger, type Logger } from "../../src/logger";
import type { LanguageProvider } from "../../src/providers/types";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { createFakeProvider, type FakeOptions } from "./provider";
import type { Scenario } from "./server";

export interface TestEnv {
  runtime: Runtime;
  logger: Logger;
  logs: string[];
  root: string;
  provider: LanguageProvider;
  /** Writes a file under the root and returns its absolute path. */
  file(rel: string, content?: string): string;
  cleanup(): void;
}

/** Temp workspace, a real runtime that writes logs into `logs`, and a fake provider. */
export function makeEnv(scenario: Scenario = {}, opts: FakeOptions = {}): TestEnv {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "groot-fake-")));
  const logs: string[] = [];
  const runtime: Runtime = { ...detectRuntime(), writeStderr: (t) => void logs.push(t) };
  return {
    runtime,
    logger: createLogger(runtime, "debug"),
    logs,
    root,
    provider: createFakeProvider(scenario, opts),
    file(rel, content = "hello\nworld\n") {
      const p = join(root, rel);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function waitFor(cond: () => boolean, ms = 3000, what = "condition"): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
    await sleep(10);
  }
}

export function pidAlive(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
