import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { root } from "./helpers";

/**
 * Limit for one child process that a test starts (a real compiler, a language server, `groot`).
 * The limit of a whole test is `--timeout` in the `test` script and in ci.yml: bunfig cannot set it.
 */
export const realProcessTimeoutMs = 60_000;

export const bundledTsc = join(root, "node_modules/typescript-6/bin/tsc");
/** The repo's own TypeScript 7 (a dev dependency), linked into TS 7 fixtures. */
export const repoTs7 = join(root, "node_modules/typescript");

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
    | "sep-tests"
    | "shell"
    | "plain-js"
    | "plain-js-bare"
    | "web"
    | "css-modules"
    | "members"
    | "test-config"
    | "habits",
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

/** A tsconfig.json for a small project whose sources are in `src/`. */
export const TSCONFIG =
  '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","target":"es2022","noEmit":true},"include":["src"]}\n';

export interface TempOptions {
  /** `folder` (default): `.git` is an empty folder, so the project is a workspace root; `init`: a real repository. */
  git?: "folder" | "init" | "none";
  /** Links in `node_modules`, by package name: the folder of the package. */
  links?: Record<string, string>;
}

/** A fresh temp project from `path: text`, with `TSCONFIG` in its root unless `files` has a package.json. */
export function tempProject(
  files: Record<string, string>,
  opts: TempOptions = {},
): { dir: string; cleanup(): void } {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "groot-fx-temp-")));
  if (opts.git === "init") spawnSync("git", ["init", "-q"], { cwd: dir });
  else if (opts.git !== "none") mkdirSync(join(dir, ".git"));
  const base = "package.json" in files ? {} : { "tsconfig.json": TSCONFIG };
  for (const [rel, text] of Object.entries({ ...base, ...files })) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  for (const [name, target] of Object.entries(opts.links ?? {})) {
    mkdirSync(dirname(join(dir, "node_modules", name)), { recursive: true });
    symlinkSync(join(dir, target), join(dir, "node_modules", name), "dir");
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** The files of one checkout of the worktree fixture: a package and an app that imports it. */
const WORKTREE_FILES: Record<string, string> = {
  "package.json": '{"name":"acme","private":true,"workspaces":["packages/*","apps/*"]}\n',
  "packages/domain/package.json":
    '{"name":"@acme/domain","type":"module","exports":{".":"./src/home.ts"}}\n',
  "packages/domain/tsconfig.json":
    '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true},"include":["src"]}\n',
  "packages/domain/src/home.ts": [
    "export interface Home {",
    "  name: string;",
    "}",
    "",
    "export function homeTitle(home: Home): string {",
    '  return "Home: " + home.name;',
    "}",
    "",
  ].join("\n"),
  "apps/web/package.json": '{"name":"web","type":"module","dependencies":{"@acme/domain":"*"}}\n',
  "apps/web/tsconfig.json":
    '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true},"include":["src"]}\n',
  "apps/web/src/page.ts": [
    'import { homeTitle } from "@acme/domain";',
    "",
    "export function page(): string {",
    '  return homeTitle({ name: "a" }) + homeTitle({ name: "b" });',
    "}",
    "",
  ].join("\n"),
};

/**
 * A main checkout with a linked git worktree at `.claude/worktrees/x`, as `git worktree add`
 * leaves it (no git binary needed). `@acme/domain` is linked in the main checkout's
 * `node_modules` only, unless `worktreeInstall`: then the worktree links its own copy too.
 */
export function worktreeFixture(opts: { worktreeInstall?: boolean } = {}): {
  main: string;
  worktree: string;
  cleanup(): void;
} {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-fx-worktree-")));
  const main = join(base, "main");
  const worktree = join(main, ".claude/worktrees/x");
  const write = (dir: string, rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  for (const [rel, text] of Object.entries(WORKTREE_FILES)) {
    write(main, rel, text);
    write(worktree, rel, text);
  }
  const link = (dir: string) => {
    mkdirSync(join(dir, "node_modules/@acme"), { recursive: true });
    symlinkSync(join(dir, "packages/domain"), join(dir, "node_modules/@acme/domain"), "dir");
  };
  link(main);
  if (opts.worktreeInstall) link(worktree);
  mkdirSync(join(main, ".git/worktrees/x"), { recursive: true });
  writeFileSync(join(main, ".git/HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(main, ".git/worktrees/x/commondir"), "../..\n");
  writeFileSync(join(main, ".git/worktrees/x/gitdir"), `${join(worktree, ".git")}\n`);
  writeFileSync(join(worktree, ".git"), `gitdir: ${join(main, ".git/worktrees/x")}\n`);
  return { main, worktree, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}
