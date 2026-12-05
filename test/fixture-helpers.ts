import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "./helpers";

/**
 * Per-test timeout for tests that run a real compiler or language server. The 5 s default is
 * too short on a loaded 2-vCPU CI machine under `bun test --parallel`. Bun cannot set it in
 * bunfig, so such a test file calls `setDefaultTimeout(realProcessTimeoutMs)` once at the top.
 */
export const realProcessTimeoutMs = 60_000;

export const bundledTsc = join(root, "node_modules/typescript-6/bin/tsc");
/** The repo's own TypeScript 7 (a dev dependency), linked into TS 7 fixtures. */
export const repoTs7 = join(root, "node_modules/typescript");
/** The repo's own basedpyright (a dev dependency), the Python server of the tests. */
export const repoPyServer = join(root, "node_modules/.bin/basedpyright-langserver");

export interface FixtureOptions {
  /** Link the repo's TypeScript 7 as the copy's `node_modules/typescript` (a TS 7 workspace). */
  ts7?: boolean;
  /** Create an empty `.git` folder, so the copy is a workspace root for the shell command. */
  git?: boolean;
}

/** Copies a fixture to a fresh temp dir (so builds and servers leave no files in the repo). */
export function copyFixture(
  name:
    | "single"
    | "monorepo"
    | "python"
    | "sep-tests"
    | "py-layout"
    | "java"
    | "shell"
    | "plain-js"
    | "plain-js-bare"
    | "web",
  opts: FixtureOptions = {},
): { dir: string; cleanup(): void } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `groot-fx-${name}-`)));
  const dir = join(base, name);
  cpSync(join(root, "test/fixtures", name), dir, { recursive: true });
  if (opts.git) mkdirSync(join(dir, ".git"));
  if (opts.ts7) {
    mkdirSync(join(dir, "node_modules"));
    symlinkSync(repoTs7, join(dir, "node_modules/typescript"), "dir");
  }
  return { dir, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}
