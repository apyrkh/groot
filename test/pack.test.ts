// The published tarball holds exactly these files: a stale file in `dist` must never ship.
import { beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { buildCli, root } from "./helpers";

setDefaultTimeout(60_000);

beforeAll(buildCli);

test("the packed file list is exact", () => {
  // --ignore-scripts: the `prepack` build cleans `dist`, and test files share it.
  const res = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: root,
    encoding: "utf8",
  });
  expect(res.status).toBe(0);
  const files = (JSON.parse(res.stdout)[0].files as { path: string }[]).map((f) => f.path).sort();
  expect(files).toEqual([
    "LICENSE",
    "README.md",
    "dist/groot.js",
    "grammars/NOTICE",
    "grammars/tree-sitter-css.wasm",
    "grammars/tree-sitter-html.wasm",
    "grammars/tree-sitter-json.wasm",
    "package.json",
    "skills/groot/shell-instructions.md",
  ]);
});

test("the build cleans dist first", async () => {
  const pkg = await Bun.file(`${root}/package.json`).json();
  expect(pkg.scripts.build).toStartWith("rm -rf dist && ");
  expect(pkg.scripts.prepack).toBe("bun run build");
});
