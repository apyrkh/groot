// `groot grep` without a language server: the pattern, the line cut, and the notes, on a stub
// core and stub files.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { hasLongLine, LONG_LINE_CHARS } from "../../src/core/text-files";
import type { ToolResult } from "../../src/core/tool-core";
import {
  compilePattern,
  SEARCH_TIMEOUT_MS,
  SKIPPED_READ_MAX,
  STRUCTURE_FILES,
  searchText,
} from "../../src/shell/grep";
import type { GrepFiles } from "../../src/shell/grep-host";
import { HIT_TEXT_MAX, hitText } from "../../src/shell/grep-format";
import { runShell, type ShellDeps } from "../../src/shell/shell";
import type { OutlineData } from "../../src/tools/outline";
import { expectGoldenIn } from "../tools/golden";

const golden = (name: string, text: string) =>
  expectGoldenIn(join(import.meta.dir, "golden"), name, text);

const matcher = (
  p: string,
  o: Partial<{ fixed: boolean; ignoreCase: boolean; word: boolean }> = {},
) => {
  const m = compilePattern(p, { fixed: false, ignoreCase: false, word: false, ...o });
  if ("error" in m) throw new Error(m.error);
  return m;
};

describe("the pattern", () => {
  test("a JavaScript regex with the u flag: ripgrep-only escapes and inline flags are errors", () => {
    for (const p of ["\\Afoo", "foo\\z", "(?i)foo", "a(b"])
      expect(compilePattern(p, { fixed: false, ignoreCase: false, word: false })).toHaveProperty(
        "error",
      );
  });

  test("-F is literal, -i ignores case, -w keeps whole words", () => {
    expect(searchText("a.b(\naxb(", matcher("a.b(", { fixed: true })).map((h) => h.line)).toEqual([
      1,
    ]);
    expect(searchText("Foo\nfoo\nbar", matcher("FOO", { ignoreCase: true })).length).toBe(2);
    const w = matcher("path", { word: true });
    expect(searchText("paths\npath\nsub_path\n./path", w).map((h) => h.line)).toEqual([2, 4]);
  });

  test("hits are lines: the first match of each line; ^ and $ hold per line", () => {
    const hits = searchText("x a a\r\nb\na", matcher("a$"));
    expect(hits.map((h) => [h.line, h.column])).toEqual([
      [1, 4],
      [3, 0],
    ]);
    // A pattern that looks around is still exact per line (no whole-text pre-check).
    expect(searchText("a\nb", matcher("(?<![a-z])b")).map((h) => h.line)).toEqual([2]);
  });

  test("a final line break starts no empty line; a BOM is not part of line 1 (as ripgrep)", () => {
    expect(searchText("a\n\nb\n", matcher("^$")).map((h) => h.line)).toEqual([2]);
    expect(searchText("x\ny\n", matcher("a*")).map((h) => h.line)).toEqual([1, 2]);
    expect(searchText("", matcher("a*"))).toEqual([]);
    expect(searchText("\uFEFFneedle\n", matcher("^needle")).map((h) => h.line)).toEqual([1]);
  });
});

describe("a very long line", () => {
  test("is one over the limit, in any line ending, whatever the file size", () => {
    const at = "x".repeat(LONG_LINE_CHARS);
    expect(hasLongLine(at)).toBe(false);
    expect(hasLongLine(`${at}x`)).toBe(true);
    expect(hasLongLine(`a\r\n${at}\r\n${at}`)).toBe(false);
    expect(hasLongLine(`${at}\r${at}\n${at}x\n`)).toBe(true);
    expect(hasLongLine("a\n".repeat(LONG_LINE_CHARS))).toBe(false);
  });

  test("is found in time linear in the text: many lines just under the limit", () => {
    // 5 MB of lines one character short of the limit: a scan per start position takes over 20 s.
    const text = `${"x".repeat(LONG_LINE_CHARS)}\n`.repeat(100);
    const started = performance.now();
    expect(hasLongLine(text)).toBe(false);
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  test("groot at names the limit and does not ask the server", async () => {
    const { deps, outlines } = stub({ code: 0 });
    const out = await runShell(
      { ...deps, readText: async () => `${"x;".repeat(LONG_LINE_CHARS)}\n` },
      ["at", "src/bundle.js:1"],
    );
    expect(outlines).toEqual([]);
    expect(out.code).toBe(1);
    expect(out.stderr).toBe(
      `src/bundle.js has a line over ${LONG_LINE_CHARS} characters (minified or bundled): no symbols for it; find the line with groot grep, or read it`,
    );
  });
});

describe("the line cut", () => {
  test("trimmed, and cut around the first match when it is far right", () => {
    expect(hitText({ line: 1, text: "    const a = 1;  ", column: 10, length: 1 })).toBe(
      "const a = 1;",
    );
    const long = `${"x".repeat(150)}NEEDLE${"y".repeat(150)}`;
    const cut = hitText({ line: 1, text: long, column: 150, length: 6 });
    expect(cut.startsWith("…")).toBe(true);
    expect(cut).toContain("NEEDLE");
    expect(cut.length).toBeLessThanOrEqual(HIT_TEXT_MAX + 2);
    const head = hitText({ line: 1, text: `NEEDLE${"y".repeat(200)}`, column: 0, length: 6 });
    expect(head).toBe(`NEEDLE${"y".repeat(HIT_TEXT_MAX - 6)}…`);
  });
});

/** Stub files: `code` TS files and `other` text files, each a line with "hit". */
function stub(opts: {
  code: number;
  other?: number;
  failOutline?: boolean;
  binary?: boolean;
  large?: boolean;
  walkCapped?: boolean;
  timeout?: boolean;
  skipped?: number;
  /** A TS file with a line over the limit, which has the hit. */
  longLine?: boolean;
}) {
  const code = Array.from({ length: opts.code }, (_, i) => `src/f${String(i).padStart(3, "0")}.ts`);
  const other = Array.from({ length: opts.other ?? 0 }, (_, i) => `docs/d${i}.md`);
  if (opts.longLine) code.push("src/bundle.ts");
  if (opts.binary) other.push("img.png");
  if (opts.large) other.push("big.json");
  const outlines: string[] = [];
  const files: GrepFiles = {
    list: async () => ({
      code,
      other,
      skipped: Array.from({ length: opts.skipped ?? 0 }, (_, i) => ({
        path: `dist/s${i}.js`,
        dir: "dist",
      })),
      walkCapped: opts.walkCapped ?? false,
    }),
    isCode: (p) => p.endsWith(".ts"),
    isTest: () => false,
    read: async (p) =>
      p.endsWith("bundle.ts")
        ? { text: `${"x;".repeat(LONG_LINE_CHARS / 2)}hit${"y;".repeat(1000)}\nsecond\n` }
        : p.endsWith("big.json")
          ? { why: "large" }
          : { text: p.endsWith(".png") ? "\u0000hit" : "top\nhit here\n}\n" },
    walkLimit: 50_000,
    maxMb: 8,
    ...(opts.timeout
      ? { searcher: () => ({ run: async () => "timeout" as const, close: () => {} }) }
      : {}),
  };
  const deps: ShellDeps = {
    core: {
      async run(tool, args): Promise<ToolResult> {
        const file = (args as { file: string }).file;
        outlines.push(file);
        if (tool !== "outline" || opts.failOutline) return { text: "server failed", isError: true };
        const data: OutlineData = {
          path: file,
          lines: ["top", "hit here", "}"],
          nodes: [
            { name: "run", label: "function", line: 2, startLine: 2, endLine: 3, children: [] },
          ] as unknown as OutlineData["nodes"],
          entries: 1,
          exports: 0,
        };
        return { text: "", data };
      },
    },
    cwd: "/w",
    version: "0.0.0",
    exists: async () => true,
    readText: async () => "",
    isFile: async () => false,
    realpath: async (p) => p,
    grep: files,
  };
  return { deps, outlines };
}

describe("size control and notes", () => {
  test("symbols for at most the bound of files; the rest is said, not dropped", async () => {
    const { deps, outlines } = stub({ code: STRUCTURE_FILES + 3 });
    const out = await runShell(deps, ["grep", "hit", "--limit", String(STRUCTURE_FILES + 3)]);
    expect(out.code).toBe(0);
    expect(outlines.length).toBe(STRUCTURE_FILES);
    expect(out.stdout).toStartWith(`${STRUCTURE_FILES + 3} hits in ${STRUCTURE_FILES + 3} files\n`);
    expect(out.stdout).toContain("src/f000.ts\n  function run (lines 2-3)\n    2: hit here\n");
    expect(out.stdout).toContain(`src/f${STRUCTURE_FILES}.ts\n  2: hit here\n`);
    expect(out.stdout).toEndWith(
      `(symbols for the first ${STRUCTURE_FILES} TS/JS files only: hits in 3 more files are shown without them)\n`,
    );
  });

  test("the default limit, the more line, and every note", async () => {
    const { deps } = stub({ code: 40, other: 20, binary: true, large: true, walkCapped: true });
    const out = await runShell(deps, ["grep", "hit"]);
    golden("grep-notes", out.stdout);
    expect(out.stdout).toStartWith("60 hits in 60 files (showing 1-50)\n");
    expect(out.stdout).toContain(
      "+10 more hits in 10 files → --offset 50, or narrow with a path\n",
    );
    expect(out.stdout).toContain("(1 binary file with a match, not shown: img.png)");
    expect(out.stdout).toContain("(1 file over 8 MB not searched: big.json)");
    expect(out.stdout).toContain("(the file listing stopped at 50000 files");
  });

  test("a file with a very long line: no outline call, the hit cut, one note", async () => {
    const { deps, outlines } = stub({ code: 1, longLine: true });
    const out = await runShell(deps, ["grep", "hit"]);
    expect(out.code).toBe(0);
    expect(outlines).toEqual(["/w/src/f000.ts"]);
    golden("grep-long-line", out.stdout);
    for (const l of out.stdout.split("\n")) expect(l.length).toBeLessThan(HIT_TEXT_MAX * 3);
  });

  test("a search past its time bound is an error that says why, not a hang or no hits", async () => {
    const { deps, outlines } = stub({ code: 2, timeout: true });
    const out = await runShell(deps, ["grep", "(a+)+$"]);
    expect(out).toEqual({
      stdout: "",
      stderr: `the search for "(a+)+$" was stopped after ${SEARCH_TIMEOUT_MS / 1000} s: the pattern backtracks too much (nested repeats such as (a+)+); simplify it, or use -F for a literal`,
      code: 1,
    });
    expect(outlines).toEqual([]);
  });

  test("files under a skipped folder: hits counted; past the read bound, files counted unread", async () => {
    const few = stub({ code: 1, skipped: 2 });
    expect((await runShell(few.deps, ["grep", "hit"])).stdout).toEndWith(
      "+2 hits in 2 files under dist left out (a folder groot skips): add it as a path\n",
    );
    const many = stub({ code: 1, skipped: SKIPPED_READ_MAX + 1 });
    expect((await runShell(many.deps, ["grep", "hit"])).stdout).toEndWith(
      `(${SKIPPED_READ_MAX + 1} files under dist not searched (a folder groot skips): add it as a path)\n`,
    );
  });

  test("a server that gives no symbols: hits shown without them, with a note", async () => {
    const { deps } = stub({ code: 2, failOutline: true });
    const out = await runShell(deps, ["grep", "hit"]);
    expect(out.stdout).toBe(
      "2 hits in 2 files\nsrc/f000.ts\n  2: hit here\nsrc/f001.ts\n  2: hit here\n(no symbols for 2 files; their hits are shown without them)\n",
    );
  });

  test("--files pages by file; past the end is said", async () => {
    const { deps, outlines } = stub({ code: 5 });
    const out = await runShell(deps, ["grep", "hit", "--files", "--limit", "2", "--offset", "2"]);
    expect(out.stdout).toBe(
      "5 hits in 5 files (showing files 3-4)\nsrc/f002.ts (1)\nsrc/f003.ts (1)\n+1 more file → --offset 4\n",
    );
    expect(outlines).toEqual([]);
    const past = await runShell(deps, ["grep", "hit", "--offset", "9"]);
    expect(past).toEqual({
      stdout: "5 hits in 5 files, --offset 9 is past the end (use --offset 0)\n",
      stderr: "",
      code: 0,
    });
  });

  test("short flags of grep are unknown to other commands", async () => {
    const { deps } = stub({ code: 1 });
    expect((await runShell(deps, ["refs", "-i", "x"])).stderr).toBe(
      'unknown flag "-i"; run groot --help',
    );
    expect((await runShell(deps, ["grep", "-x", "hit"])).stderr).toBe(
      'unknown flag "-x"; run groot --help',
    );
    expect((await runShell(deps, ["grep", "-n", "hit"])).code).toBe(0);
  });
});
