// One wording: no printed text names a tool or an argument of the old MCP API, and a
// process never tells the agent to repeat a command.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { allTools } from "../src/tools/index";
import { root } from "./helpers";

/** Words of the old API, and `retry` (the one wording says `run the command again`). */
const OLD_WORDS = /lsp_|symbol_brief|dryRun|(?<!--)(?:offset|limit|depth|snippets)=|\bretry\b/;

const filesIn = (dir: string, ext: string): string[] =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(ext))
    .map((f) => join(dir, f))
    .sort();

const GOLDEN_DIRS = ["test/tools/golden", "test/shell/golden"];

/** The sources whose strings are printed: the formatters, the notes and the shell's own text. */
const TEXT_SOURCES = [
  ...filesIn("src/tools/format", ".ts"),
  "src/core/notes.ts",
  "src/core/position.ts",
  "src/shell/format.ts",
  "src/shell/grep-format.ts",
  "src/guide.ts",
];

/** The string and template literals of a source file: the text it can print. */
function literals(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  return [...code.matchAll(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)].map((m) => m[0]);
}

const hits = (file: string, texts: readonly string[], re: RegExp) =>
  texts.flatMap((t) => (re.test(t) ? [`${file}: ${t.slice(0, 120)}`] : []));

describe("one wording", () => {
  test("no golden file holds a word of the old API", () => {
    const found = GOLDEN_DIRS.flatMap((d) => filesIn(d, ".txt")).flatMap((f) =>
      hits(f, readFileSync(join(root, f), "utf8").split("\n"), OLD_WORDS),
    );
    expect(found).toEqual([]);
  });

  test("no formatter or note source prints a word of the old API", () => {
    const found = TEXT_SOURCES.flatMap((f) =>
      hits(f, literals(readFileSync(join(root, f), "utf8")), OLD_WORDS),
    );
    expect(found).toEqual([]);
  });

  test("the scan sees a planted word", () => {
    expect(hits("x", ["+3 more → offset=20"], OLD_WORDS)).toHaveLength(1);
    expect(hits("x", literals('const a = "use lsp_hover";'), OLD_WORDS)).toHaveLength(1);
    expect(hits("x", literals("// lsp_hover in a comment\nconst a = 1;"), OLD_WORDS)).toEqual([]);
  });

  test("no answer of the shell command says repeat or retry", () => {
    const found = filesIn("test/shell/golden", ".txt").flatMap((f) =>
      hits(f, readFileSync(join(root, f), "utf8").split("\n"), /\brepeat|\bretry/i),
    );
    expect(found).toEqual([]);
  });
});

describe("one name per operation", () => {
  const OLD_NAMES = /lsp_|symbol_brief|groot_status/;

  test("no file in src/ holds an old name", () => {
    const found = filesIn("src", ".ts").flatMap((f) =>
      hits(f, readFileSync(join(root, f), "utf8").split("\n"), OLD_NAMES),
    );
    expect(found).toEqual([]);
  });

  test("the operations have the names of the commands", () => {
    expect(allTools.map((t) => t.name).sort()).toEqual(
      "brief check def hover mv outline refs rename status symbols".split(" "),
    );
  });
});

describe("docs for the command API", () => {
  const read = (rel: string) => readFileSync(join(root, rel), "utf8");
  const OLD_TOOLS = /lsp_[a-z_]+|symbol_brief|groot_guide|groot:\/\/guide|SKILL\.md/;

  test("the README names no old tool", () => {
    const lines = read("README.md").split("\n");
    expect(lines.filter((l) => OLD_TOOLS.test(l))).toEqual([]);
  });

  test("CLAUDE.md, the smoke test and package.json name no old tool", () => {
    for (const f of ["CLAUDE.md", "docs/smoke-test.md", "package.json"])
      expect(`${f}: ${OLD_TOOLS.test(read(f))}`).toBe(`${f}: false`);
  });
});
