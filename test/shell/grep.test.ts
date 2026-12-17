// `groot grep`, in process, on a real TypeScript server and a temp copy of the `shell` fixture.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromCwd } from "../../src/core/paths";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { grepFiles } from "../../src/shell/grep";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";

setDefaultTimeout(realProcessTimeoutMs);

const goldenDir = join(import.meta.dir, "golden");
const golden = (name: string, text: string) => expectGoldenIn(goldenDir, name, text);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");
const provider = createTsProvider({ logger });

const fx = copyFixture("shell", { git: true });
// Files of the copy only: a non-code file and a test file that hold the searched words.
mkdirSync(join(fx.dir, "docs"));
writeFileSync(
  join(fx.dir, "docs/notes.md"),
  "# Notes\n\nCall mergePath(a, b) to join two parts.\nA literal: p.replace(/ is not a regex here.\n",
);
writeFileSync(
  join(fx.dir, "test/store.test.ts"),
  'import { mergePath } from "../src/router/path";\n\nexport const joined = mergePath("a", "b");\n',
);
// A second root, outside the first: a real git work tree.
const repo = realpathSync(mkdtempSync(join(tmpdir(), "groot-grep-git-")));
const core = createToolCore({ runtime, logger, providers: [provider], tools: allTools });
afterAll(async () => {
  await core.dispose();
  fx.cleanup();
  rmSync(repo, { recursive: true, force: true });
});

const sh = (cwd: string, ...argv: string[]) =>
  runShell(
    {
      core,
      cwd,
      version: "0.0.0",
      exists: (p) => runtime.exists(p),
      readText: (p) => runtime.readFile(p).catch(() => undefined),
      isFile: async (p) => (await runtime.stat(p))?.isFile === true,
      realpath: (p) => runtime.realpath(p).catch(() => p),
      grep: grepFiles(runtime, provider),
    },
    argv,
  );
const grep = (...argv: string[]) => sh(fx.dir, "grep", ...argv);

describe("groot grep", () => {
  test("one hit, a fixed string with regex characters: under the one-line function", async () => {
    const out = await grep("-F", "p.replace(/", "src");
    expect(out.code).toBe(0);
    expect(out.stderr).toBe("");
    golden("grep-one-hit", out.stdout);
    expect(out.stdout).toContain(
      "  function clean (lines 11-11) in method add (lines 9-13)\n    11: ",
    );
  });

  test("a one-line top-level statement: under top level, its text printed once", async () => {
    const out = await grep("-F", "export const page", "src");
    expect(out.code).toBe(0);
    golden("grep-one-line-top-level", out.stdout);
    expect(out.stdout).toBe(
      '1 hit in 1 file\nsrc/page.ts\n  top level\n    4: export const page = mergePath("/", "page");\n',
    );
  });

  test("many hits in one symbol: one header with its range, the hit lines under it", async () => {
    const out = await grep("full", "src/store.ts");
    expect(out.code).toBe(0);
    golden("grep-one-symbol", out.stdout);
    expect(out.stdout).toBe(
      "2 hits in 1 file\nsrc/store.ts\n  method add (lines 9-13) in class Store (lines 6-14)\n    10: const full = mergePath(this.base, path);\n    12: return clean(full);\n",
    );
  });

  test("top-level hits are top level, never a neighbour; TS/JS first, then text files; tests left out", async () => {
    const out = await grep("mergePath");
    expect(out.code).toBe(0);
    golden("grep-workspace", out.stdout);
    expect(out.stdout).toContain("src/store.ts\n  top level\n    1: import { mergePath }");
    // An import and a one-line constant, no symbol between: one `top level` group.
    expect(out.stdout).toContain(
      'src/page.ts\n  top level\n    1: // mergePath here is the one from utils.\n    2: import { mergePath } from "./utils/url";\n    4: export const page = mergePath("/", "page");\nsrc/router',
    );
    expect(out.stdout).toContain("-- other files --\ndocs/notes.md\n  3: Call mergePath(a, b)");
    expect(out.stdout).toEndWith("+2 hits in 1 test file left out: add --tests\n");
  });

  test("--tests includes test files, after the others", async () => {
    const out = await grep("mergePath", "--tests", "--files");
    expect(out.code).toBe(0);
    golden("grep-files-tests", out.stdout);
    expect(out.stdout).toContain("test/store.test.ts (2)\n-- other files");
  });

  test("the limit: an honest last line with the next offset; the offset pages on", async () => {
    const out = await grep("mergePath", "--limit", "2");
    golden("grep-limit", out.stdout);
    expect(out.stdout).toContain("(showing 1-2)");
    expect(out.stdout).toContain("more hits in");
    expect(out.stdout).toContain("→ --offset 2, or narrow with a path");
    const next = await grep("mergePath", "--limit", "2", "--offset=2");
    expect(next.stdout.split("\n")[0]).toContain("(showing 3-4)");
  });

  test("--files: files with hit counts, no language server needed", async () => {
    const out = await grep("mergePath", "--files");
    expect(out.code).toBe(0);
    golden("grep-files", out.stdout);
  });

  test("-i and -w", async () => {
    const i = await grep("-i", "STORE", "src/store.ts");
    expect(i.stdout).toContain("6: export class Store {");
    const loose = await grep("path", "src/store.ts", "--files");
    const word = await grep("-w", "path", "src/store.ts", "--files");
    golden("grep-word", `${loose.stdout}${word.stdout}`);
    // `paths` and `./router/path` (a word) differ: -w keeps the whole word only.
    expect(loose.stdout).toStartWith("5 hits in 1 file");
    expect(word.stdout).toStartWith("3 hits in 1 file");
  });

  test("a path narrows the scope; paths are shown from the working directory", async () => {
    const out = await grep("mergePath", "src/utils");
    expect(out.stdout).toBe(
      "1 hit in 1 file\nsrc/utils/url.ts\n  function mergePath (lines 1-3)\n    1: export function mergePath(a: string, b: string): string {\n",
    );
    const sub = await sh(join(fx.dir, "src/utils"), "grep", "mergePath", "../router");
    expect(sub.stdout).toContain("\n../router/path.ts\n");
    // The default scope is the working directory.
    const here = await sh(join(fx.dir, "src/utils"), "grep", "mergePath", "--files");
    expect(here.stdout).toBe("1 hit in 1 file\nurl.ts (1)\n");
  });

  test("no hits is an answer: stdout says so, stderr is empty, exit 0", async () => {
    expect(await grep("noSuchWordAnywhere")).toEqual({ stdout: "no hits\n", stderr: "", code: 0 });
  });

  test("--no-tests asks for the default: the same answer as without it", async () => {
    const plain = await grep("mergePath");
    expect(await grep("mergePath", "--no-tests")).toEqual(plain);
    expect(plain.stdout).toContain("left out: add --tests");
  });

  test("no hits for a pattern with \\|: a hint with the same command and |", async () => {
    const out = await grep("mergePathX\\|noSuchWord", "src", "-w");
    expect(out.code).toBe(0);
    golden("grep-alternation-hint", out.stdout);
  });

  test("\\| with hits, or with -F: no hint", async () => {
    const ws = realpathSync(mkdtempSync(join(tmpdir(), "groot-grep-bars-")));
    try {
      mkdirSync(join(ws, ".git"));
      writeFileSync(join(ws, "notes.txt"), "keep a || b here\n");
      const hits = await sh(ws, "grep", "a \\|\\| b");
      expect(hits.stdout).toBe(
        "1 hit in 1 file\n-- other files --\nnotes.txt\n  1: keep a || b here\n",
      );
      const fixed = await sh(ws, "grep", "-F", "x\\|y");
      expect(fixed.stdout).toBe("no hits\n");
      // `\\|` is a literal backslash, then the alternation: nothing to suggest.
      const escaped = await sh(ws, "grep", "x\\\\|zz");
      expect(escaped.stdout).toBe("no hits\n");
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  test("a folder groot skips: its hits are counted in a note; named as a path, it is searched", async () => {
    // `git ls-files` names what the walk skips: a real work tree of its own.
    mkdirSync(join(repo, "build"));
    writeFileSync(join(repo, "build/release.ts"), "export const gitSkipWord = 1;\n");
    writeFileSync(join(repo, "index.ts"), "export const other = 1;\n");
    expect(spawnSync("git", ["init", "-q"], { cwd: repo }).status).toBe(0);
    const out = await sh(repo, "grep", "gitSkipWord");
    expect(out).toEqual({
      stdout:
        "no hits\n+1 hit in 1 file under build left out (a folder groot skips): add it as a path\n",
      stderr: "",
      code: 0,
    });
    const named = await sh(repo, "grep", "gitSkipWord", "build");
    expect(named.stdout).toBe(
      "1 hit in 1 file\nbuild/release.ts\n  top level\n    1: export const gitSkipWord = 1;\n",
    );
  });

  test("a folder the scan leaves out, named as a path, is walked whole", async () => {
    mkdirSync(join(fx.dir, "node_modules/lib/dist/node_modules/deep"), { recursive: true });
    writeFileSync(
      join(fx.dir, "node_modules/lib/dist/index.d.ts"),
      "export declare function libOnlyWord(): void;\n",
    );
    writeFileSync(join(fx.dir, "node_modules/lib/README.md"), "libOnlyWord docs\n");
    writeFileSync(join(fx.dir, "node_modules/lib/dist/node_modules/deep/x.js"), "libOnlyWord\n");
    expect((await grep("libOnlyWord")).stdout).toBe("no hits\n");
    const named = await grep("libOnlyWord", "node_modules/lib", "--files");
    expect(named).toEqual({
      stdout:
        "3 hits in 3 files\nnode_modules/lib/dist/index.d.ts (1)\nnode_modules/lib/dist/node_modules/deep/x.js (1)\n-- other files --\nnode_modules/lib/README.md (1)\n",
      stderr: "",
      code: 0,
    });
  });

  test("a gitignored folder, named as a path, is searched", async () => {
    mkdirSync(join(repo, "generated"));
    writeFileSync(join(repo, "generated/out.txt"), "ignoredWord\n");
    writeFileSync(join(repo, ".gitignore"), "generated/\n");
    expect((await sh(repo, "grep", "ignoredWord")).stdout).toBe("no hits\n");
    expect((await sh(repo, "grep", "ignoredWord", "generated")).stdout).toBe(
      "1 hit in 1 file\n-- other files --\ngenerated/out.txt\n  1: ignoredWord\n",
    );
  });

  test("an invalid pattern is one error line that names the flavor", async () => {
    const out = await grep("p.replace(/");
    expect(out.stdout).toBe("");
    expect(out.code).toBe(1);
    golden("grep-invalid", out.stderr);
    expect(out.stderr).toStartWith('invalid pattern "p.replace(/": ');
    expect(out.stderr).toContain("groot grep takes a JavaScript regex");
    expect(out.stderr).not.toContain("\n");
    const rust = await grep("\\Afoo");
    expect(rust.code).toBe(1);
    expect(rust.stderr).toStartWith('invalid pattern "\\\\Afoo"');
  });

  test("a missing path, an empty folder and a folder outside the workspace are errors", async () => {
    expect(await grep("x", "nope")).toEqual({
      stdout: "",
      stderr: "file not found: nope",
      code: 1,
    });
    mkdirSync(join(fx.dir, "empty"));
    expect((await grep("x", "empty")).stderr).toBe("no file to search under empty");
    const outside = fromCwd(fx.dir, repo);
    expect((await grep("x", outside)).stderr).toBe(
      `${outside} is outside the workspace; give a folder inside it, or a file`,
    );
  });

  test("a pattern that starts with - after --", async () => {
    const out = await grep("--files", "--", "-> ", "src");
    expect(out.code).toBe(0);
    expect(out.stdout).toBe("no hits\n");
  });
});
