// A git worktree inside the main checkout, with no install of its own: the language server
// loads the workspace package twice. One symbol is one match, `refs` finds the uses that bind
// to the main checkout's copy, and `rename` refuses only for such a symbol.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { realProcessTimeoutMs, worktreeFixture } from "./fixture-helpers";
import { buildCli, root } from "./helpers";

setDefaultTimeout(realProcessTimeoutMs);

const groot = join(root, "dist/groot.js");

beforeAll(buildCli);

function runIn(cwd: string, engine: string, ...args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, GROOT_TS_ENGINE: engine };
  delete env.GROOT_LOG;
  const res = spawnSync("node", [groot, ...args], {
    cwd,
    encoding: "utf8",
    timeout: realProcessTimeoutMs,
    env,
  });
  return { out: res.stdout, err: res.stderr, code: res.status };
}

for (const engine of ["tsgo", "ts-ls"]) {
  describe(`worktree without its own install (${engine})`, () => {
    const fx = worktreeFixture();
    afterAll(() => fx.cleanup());
    const run = (...args: string[]) => runIn(fx.worktree, engine, ...args);
    const page = () => readFileSync(join(fx.worktree, "apps/web/src/page.ts"), "utf8");
    const home = () => readFileSync(join(fx.worktree, "packages/domain/src/home.ts"), "utf8");

    test("def answers with the worktree's declaration, no list", () => {
      const res = run("def", "homeTitle", "--no-body");
      expect(res).toEqual({
        out: "homeTitle → packages/domain/src/home.ts:5:17 (lines 5-7)\n  export function homeTitle(home: Home): string {\n",
        err: "",
        code: 0,
      });
    });

    test("symbols prints one line", () => {
      expect(run("symbols", "homeTitle").out).toBe(
        "homeTitle  function  packages/domain/src/home.ts:5\n",
      );
    });

    test("refs lists the worktree app's uses and no file of the main checkout", () => {
      const res = run("refs", "homeTitle", "--no-snippets");
      expect(res).toEqual({
        out: "homeTitle: 3 refs in 1 file\napps/web/src/page.ts  1:10 · page 4:10 4:37\n",
        err: "",
        code: 0,
      });
    });

    test("brief counts the same uses", () => {
      const res = run("brief", "homeTitle");
      expect(res.code).toBe(0);
      expect(res.out).toContain("3 refs in 1 file");
    });

    test("rename of the symbol with a twin writes nothing and says why", () => {
      const before = [page(), home()];
      for (const dry of [["--dry-run"], []]) {
        const res = run("rename", "homeTitle", "titleOf", ...dry);
        expect(res).toEqual({
          out: "",
          err: "groot: not renamed: imports in this worktree resolve to the main checkout's copy, ../../../packages/domain/src/home.ts, so a rename here would miss uses; install dependencies in this worktree so the package resolves here, then rename again\n",
          code: 1,
        });
      }
      expect([page(), home()]).toEqual(before);
    });

    test("a place given by the agent: refs at both copies, rename refuses", () => {
      const at = "packages/domain/src/home.ts:5";
      expect(run("refs", "homeTitle", at, "--no-snippets").out).toBe(
        "homeTitle: 3 refs in 1 file\napps/web/src/page.ts  1:10 · page 4:10 4:37\n",
      );
      const before = [page(), home()];
      const res = run("rename", "homeTitle", "titleOf", at, "--dry-run");
      expect(res.code).toBe(1);
      expect(res.err).toStartWith("groot: not renamed: imports in this worktree resolve");
      expect([page(), home()]).toEqual(before);
    });

    test("rename of a symbol with no twin works", () => {
      const res = run("rename", "page", "render");
      expect(res.code).toBe(0);
      expect(page()).toContain("export function render(): string {");
    });
  });

  describe(`worktree with its own install (${engine})`, () => {
    const fx = worktreeFixture({ worktreeInstall: true });
    afterAll(() => fx.cleanup());
    const run = (...args: string[]) => runIn(fx.worktree, engine, ...args);

    test("refs lists the app's uses, and rename renames them", () => {
      expect(run("refs", "homeTitle", "--no-snippets").out).toBe(
        "homeTitle: 3 refs in 1 file\napps/web/src/page.ts  1:10 · page 4:10 4:37\n",
      );
      const res = run("rename", "homeTitle", "titleOf", "--dry-run");
      expect(res.code).toBe(0);
      expect(res.out).toContain("apps/web/src/page.ts: 1:10, 4:10, 4:37");
    });
  });
}
