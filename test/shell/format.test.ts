// The shell command without a language server: help, flags, errors and the list format.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "gpt-tokenizer";
import type { ToolResult } from "../../src/core/tool-core";
import {
  renderShellInstructions,
  SHELL_INSTRUCTION_LINES,
  SHELL_INSTRUCTIONS_BUDGET,
  SHELL_INSTRUCTIONS_HEADER,
  SHELL_INSTRUCTIONS_INTRO,
} from "../../src/guide";
import { formatList, HELP, type ListedMatch } from "../../src/shell/format";
import { runShell, type ShellDeps } from "../../src/shell/shell";
import { root } from "../helpers";
import { expectGoldenIn } from "../tools/golden";

const goldenDir = join(import.meta.dir, "golden");
const golden = (name: string, text: string) => expectGoldenIn(goldenDir, name, text);

/** A shell on a fake core that records its calls; `/w` is the working directory. */
function fake(files: readonly string[] = [], answer: ToolResult = { text: "answer" }) {
  const calls: { tool: string; args: unknown }[] = [];
  const deps: ShellDeps = {
    core: {
      run: async (tool, args) => {
        calls.push({ tool, args });
        return answer;
      },
    },
    cwd: "/w",
    version: "9.9.9",
    exists: async (p) => p === "/w/.git" || files.includes(p),
    readText: async () => undefined,
    realpath: async (p) => p,
  };
  return { calls, sh: (...argv: string[]) => runShell(deps, argv) };
}

describe("help and version", () => {
  test("help: golden, at most 28 lines, one example per command", async () => {
    golden("help", HELP);
    expect(HELP.split("\n").length).toBeLessThanOrEqual(28);
    for (const c of [
      "refs",
      "def",
      "at",
      "outline",
      "symbols",
      "rename",
      "mv",
      "grep",
      "instructions",
    ])
      expect(HELP.split("\n").filter((l) => l.startsWith(`    groot ${c} `))).toHaveLength(1);
    expect(HELP).toContain("A hint x=N in an answer is the flag --x=N.");
    const { sh } = fake();
    for (const argv of [["--help"], ["-h"], ["refs", "-h"], ["help"]])
      expect(await sh(...argv)).toEqual({ stdout: `${HELP}\n`, stderr: "", code: 0 });
    // No command: the help, but not a success.
    expect((await sh()).code).toBe(1);
  });

  test("--version", async () => {
    expect(await fake().sh("--version")).toEqual({ stdout: "groot 9.9.9\n", stderr: "", code: 0 });
  });
});

describe("flags", () => {
  test("every -x is a flag; unknown, misplaced and bad values fail before any call", async () => {
    const { sh, calls } = fake();
    const errors: string[] = [];
    for (const argv of [
      ["refs", "-n", "mergePath"],
      ["rename", "a", "b", "--dryrun"],
      ["refs", "a", "--offset=x"],
      ["refs", "a", "--offset", "-1"],
      ["refs", "a", "--limit"],
      ["refs", "a", "--offset=1.5"],
      ["rename", "a", "b", "--dry-run=yes"],
      ["refs", "a", "--dry-run"],
      ["outline", "a.ts", "--limit", "3"],
      ["frobnicate"],
      ["refs"],
      ["mv", "a.ts"],
      ["refs", "a", "b.ts", "c"],
    ]) {
      const out = await sh(...argv);
      expect(out.code).toBe(1);
      expect(out.stdout).toBe("");
      expect(out.stderr.split("\n")).toHaveLength(1);
      errors.push(`${argv.join(" ")}  →  ${out.stderr}`);
    }
    golden("errors-flags", errors.join("\n"));
    expect(calls).toEqual([]);
  });

  test("--offset and --limit go to lsp_references; the paging hint works as a flag", async () => {
    const { sh, calls } = fake(["/w/src/a.ts"]);
    expect((await sh("refs", "a", "src/a.ts:3", "--offset=30", "--limit", "10")).code).toBe(0);
    expect(calls).toEqual([
      {
        tool: "lsp_references",
        args: { file: "/w/src/a.ts", line: 3, symbol: "a", offset: 30, limit: 10 },
      },
    ]);
  });

  test("a dry run reaches the tool; without the flag it writes", async () => {
    const { sh, calls } = fake(["/w/src/a.ts"]);
    await sh("rename", "a", "b", "src/a.ts:1", "--dry-run");
    await sh("mv", "src/a.ts", "src/b.ts", "--dry-run");
    await sh("mv", "src/a.ts", "src/b.ts");
    expect(calls.map((c) => (c.args as { dryRun: boolean }).dryRun)).toEqual([true, true, false]);
    expect(calls[1]).toEqual({
      tool: "lsp_move_file",
      args: { file: "/w/src/a.ts", newPath: "/w/src/b.ts", dryRun: true },
    });
  });
});

describe("review fixes", () => {
  test("Object keys are not commands or flags", async () => {
    const { sh, calls } = fake();
    expect((await sh("toString", "--dry-run")).stderr).toBe(
      'unknown command "toString"; run groot --help',
    );
    expect(await sh("constructor")).toEqual({
      stdout: "",
      stderr: 'unknown command "constructor"; run groot --help',
      code: 1,
    });
    expect((await sh("refs", "a", "--constructor")).stderr).toBe(
      'unknown flag "--constructor"; run groot --help',
    );
    expect(calls).toEqual([]);
  });

  test("ready commands quote words the shell would change", async () => {
    const entry = (file: string, line: number) => ({
      name: "$state",
      label: "const",
      path: file.slice(3),
      line,
      file,
      lineText: "",
      tier: 1,
    });
    const data = {
      entries: [entry("/w/b.ts", 2), entry("/w/my lib/a.ts", 3)],
      total: 2,
      notes: [],
      exact: [entry("/w/b.ts", 2), entry("/w/my lib/a.ts", 3)],
      exactCut: false,
    };
    const { sh } = fake([], { text: "", data });
    const out = await sh("refs", "$state");
    expect(out.code).toBe(2);
    expect(out.stdout).toBe(
      `2 matches for "$state"; run one:
groot refs '$state' b.ts:2   # $state
groot refs '$state' 'my lib/a.ts:3'   # $state
`,
    );
  });

  test("Container.member in a file that does not declare it: asks for the line, no guess", async () => {
    const { sh, calls } = fake(["/w/src/x.ts"], {
      text: "",
      data: { entries: [], total: 0, notes: [] },
    });
    const out = await sh("rename", "A.run", "go", "src/x.ts");
    expect(out.code).toBe(1);
    expect(out.stderr).toBe('no declaration or use of "A.run" in src/x.ts; give src/x.ts:<line>');
    expect(calls.map((c) => c.tool)).toEqual(["lsp_workspace_symbol"]);
  });
});

describe("errors", () => {
  test("a missing file is one line with the path as typed, before any call", async () => {
    const { sh, calls } = fake();
    expect(await sh("outline", "nope.ts")).toEqual({
      stdout: "",
      stderr: "file not found: nope.ts",
      code: 1,
    });
    expect((await sh("refs", "a", "src/nope.ts:3")).stderr).toBe("file not found: src/nope.ts");
    expect((await sh("mv", "nope.ts", "b.ts")).stderr).toBe("file not found: nope.ts");
    expect(calls).toEqual([]);
  });

  test("a tool error is its first line only", async () => {
    const { sh } = fake(["/w/a.ts"], { text: "first\nsecond", isError: true });
    expect(await sh("outline", "a.ts")).toEqual({ stdout: "", stderr: "first", code: 1 });
  });
});

describe("the list", () => {
  const m = (path: string, inTest = false, name = "Context"): ListedMatch => ({
    command: `groot refs Context ${path}`,
    name,
    inTest,
  });

  test("at most 5 ready commands and one count line", () => {
    const matches = [
      m("src/a.ts:1"),
      m("src/b.ts:3"),
      m("src/c.ts:1"),
      m("src/d.ts:1", false, "Types.Context"),
      ...Array.from({ length: 8 }, (_, i) => m(`test/c${i}.test.ts:1`, true)),
    ];
    golden(
      "list-many",
      formatList({ name: "Context", matches, narrow: "groot refs Context <file>" }),
    );
  });

  test("a cut search is named in the header", () => {
    golden(
      "list-cut",
      formatList({
        name: "get",
        matches: [m("src/a.ts:1"), m("src/b.ts:3")],
        narrow: "groot refs get <file>",
        cut: true,
      }),
    );
  });

  test("one match of a cut search is singular", () => {
    const out = formatList({
      name: "get",
      matches: [m("src/a.ts:1")],
      narrow: "groot refs get <file>",
      cut: true,
    });
    expect(out.split("\n")[0]).toBe(
      'at least 1 match for "get"; the search was cut, so more may exist; run one:',
    );
  });

  test("no count line when all fit", () => {
    golden(
      "list-two",
      formatList({
        name: "Context",
        matches: [m("src/a.ts:1"), m("test/a.test.ts:2", true)],
        narrow: "groot refs Context <file>",
      }),
    );
  });
});

describe("the shell instructions block", () => {
  const read = (rel: string) => readFileSync(join(root, rel), "utf8");

  test("groot instructions prints the shipped file", async () => {
    const out = await fake().sh("instructions");
    expect(out.code).toBe(0);
    expect(out.stdout).toBe(renderShellInstructions());
    expect(read("skills/groot/shell-instructions.md")).toBe(renderShellInstructions());
    golden("instructions", renderShellInstructions());
  });

  test("the README holds the block verbatim", () => {
    expect(read("README.md")).toContain(renderShellInstructions());
  });

  test("the block: header, one intro line, one line per form, exit 2, then --help last", () => {
    const block = renderShellInstructions();
    const lines = block.trimEnd().split("\n");
    expect(lines[0]).toBe(SHELL_INSTRUCTIONS_HEADER);
    expect(lines[1]).toBe(SHELL_INSTRUCTIONS_INTRO);
    for (const c of ["refs", "def", "at", "grep", "rename", "mv", "outline", "symbols"])
      expect(block).toContain(`- \`groot ${c} `);
    for (const l of lines.slice(2, -2)) expect(l).toMatch(/^- `groot [^`]+`.* - \S/);
    expect(lines.at(-2)).toContain("exits with code 2");
    expect(lines.at(-1)).toBe("- `groot --help` - all options");
    expect(block).not.toContain("groot instructions");
    expect(block.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(
      SHELL_INSTRUCTION_LINES.length,
    );
    expect(encode(block).length).toBeLessThanOrEqual(SHELL_INSTRUCTIONS_BUDGET);
  });
});
