// The tree walk skips what git ignores, and walks as before without git.
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanTree } from "../../src/core/dependents";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const provider = createTsProvider({
  logger: createLogger({ ...runtime, writeStderr: () => {} }, "error"),
});
const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-scan-git-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
function tree(files: Record<string, string>, init: boolean): string {
  const root = join(base, `r${n++}`);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  if (init) spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

const files = {
  ".gitignore": "generated/\n*.local.ts\n",
  "tsconfig.json": "{}",
  "src/a.ts": "export const a = 1;\n",
  "src/b.local.ts": "export const b = 1;\n",
  "generated/api/c.ts": "export const c = 1;\n",
  "generated/api/tsconfig.json": "{}",
  "other/d.ts": "export const d = 1;\n",
};

describe("scanTree and .gitignore", () => {
  test("files and project markers that git ignores are skipped", async () => {
    const scan = await scanTree(runtime, provider, tree(files, true));
    expect([...scan.candidates].sort()).toEqual(["other/d.ts", "src/a.ts"]);
    expect([...scan.projectDirs]).toEqual([""]);
  });

  test("a folder that is a nested repository is walked whole", async () => {
    const root = tree({ ...files, "nested/x.ts": "export const x = 1;\n" }, true);
    spawnSync("git", ["init", "-q"], { cwd: join(root, "nested") });
    const scan = await scanTree(runtime, provider, root);
    expect([...scan.candidates].sort()).toEqual(["nested/x.ts", "other/d.ts", "src/a.ts"]);
  });

  test("a tracked file stays even when a rule would ignore it", async () => {
    const root = tree(files, true);
    spawnSync("git", ["add", "-f", "src/b.local.ts"], { cwd: root });
    const scan = await scanTree(runtime, provider, root);
    expect(scan.candidates).toContain("src/b.local.ts");
  });

  test("an untracked file with a decomposed (NFD) name is kept", async () => {
    // git prints names precomposed on macOS; the folder listing keeps them as stored.
    const dir = "cafe\u0301";
    const scan = await scanTree(
      runtime,
      provider,
      tree({ ...files, [`${dir}/e.ts`]: "export const e = 1;\n" }, true),
    );
    expect(scan.candidates.map((p) => p.normalize("NFC"))).toContain("caf\u00e9/e.ts");
  });

  test("a folder whose case changed on disk only is kept", async () => {
    const root = tree({ ...files, "Lib/f.ts": "export const f = 1;\n" }, true);
    spawnSync("git", ["add", "-A"], { cwd: root });
    // Two steps, so that a case-insensitive disk renames too; git keeps `Lib/` in its index.
    spawnSync("mv", ["Lib", "tmp-lib"], { cwd: root });
    spawnSync("mv", ["tmp-lib", "lib"], { cwd: root });
    const scan = await scanTree(runtime, provider, root);
    expect(scan.candidates).toContain("lib/f.ts");
  });

  test("a repository named by GIT_DIR is not the root's own", async () => {
    const root = tree(files, true);
    const other = tree({ "x.ts": "export const x = 1;\n" }, true);
    spawnSync("git", ["add", "-A"], { cwd: other });
    const saved = { dir: process.env.GIT_DIR, tree: process.env.GIT_WORK_TREE };
    process.env.GIT_DIR = join(other, ".git");
    process.env.GIT_WORK_TREE = other;
    try {
      const scan = await scanTree(runtime, provider, root);
      expect([...scan.candidates].sort()).toEqual(["other/d.ts", "src/a.ts"]);
    } finally {
      for (const [k, v] of [
        ["GIT_DIR", saved.dir],
        ["GIT_WORK_TREE", saved.tree],
      ] as const) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test("outside a git work tree nothing more is skipped", async () => {
    const scan = await scanTree(runtime, provider, tree(files, false));
    expect([...scan.candidates].sort()).toEqual([
      "generated/api/c.ts",
      "other/d.ts",
      "src/a.ts",
      "src/b.local.ts",
    ]);
  });
});
