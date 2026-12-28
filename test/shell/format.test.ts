// The shell command without a language server: help, flags, errors and the list format.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "gpt-tokenizer";
import type { ToolResult } from "../../src/core/tool-core";
import {
  INSTRUCTION_FACTS,
  INSTRUCTION_IDEA,
  INSTRUCTION_LINES,
  INSTRUCTION_RULE,
  INSTRUCTION_SWAPS,
  INSTRUCTIONS_BUDGET,
  INSTRUCTIONS_HEADER,
  INSTRUCTIONS_INTRO,
  renderInstructions,
} from "../../src/guide";
import { formatList, HELP, type ListedMatch, noSymbol, noSymbolCut } from "../../src/shell/format";
import {
  COMMANDS,
  FLAGS,
  runShell,
  SHORT,
  type ShellDeps,
  stderrText,
} from "../../src/shell/shell";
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
  test("help: golden, at most 45 lines, one example per command", async () => {
    golden("help", HELP);
    expect(HELP.split("\n").length).toBeLessThanOrEqual(45);
    for (const c of Object.keys(COMMANDS))
      expect(
        HELP.split("\n").filter((l) => l === `    groot ${c}` || l.startsWith(`    groot ${c} `)),
      ).toHaveLength(1);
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

describe("the command table", () => {
  const helpLines = HELP.split("\n");
  /** The usage line of a command in the help: `  groot <cmd> … - description`. */
  const usageOf = (c: string) => helpLines.filter((l) => l.startsWith(`  groot ${c} `));
  const longFlags = (text: string) => [...text.matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]);

  test("help names every command and every flag of the table", () => {
    for (const [c, spec] of Object.entries(COMMANDS)) {
      const [usage] = usageOf(c);
      expect(usageOf(c)).toHaveLength(1);
      // `-n` of grep has no effect, and `grep --no-tests` and `def --body` ask for the
      // default, so the help leaves them out.
      const silent = { grep: ["line-number", "no-tests"], def: ["body"] }[c] ?? [];
      for (const f of spec.flags.filter((x) => !silent.includes(x))) {
        const short = Object.entries(SHORT).find(([, long]) => long === f)?.[0];
        expect(`${c}: ${usage?.includes(short ? `[${short}]` : `--${f}`)}`).toBe(`${c}: true`);
      }
    }
  });

  test("help names no command and no flag that the table has not", () => {
    for (const l of helpLines) {
      const m = /^ {2,4}groot ([a-z]+) /.exec(l);
      if (m) expect(Object.keys(COMMANDS)).toContain(m[1] as string);
      if (!m) continue;
      const spec = COMMANDS[m[1] as string];
      for (const f of longFlags(l)) expect(spec?.flags).toContain(f as string);
    }
    // `--flag N or --flag=N` is the note on how a value is written, not a flag.
    for (const f of longFlags(HELP).filter((x) => x !== "flag"))
      expect(Object.keys(FLAGS)).toContain(f as string);
  });

  test("the usage of a command names its own flags only", () => {
    for (const spec of Object.values(COMMANDS))
      for (const f of longFlags(spec.usage)) expect(spec.flags).toContain(f as string);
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
      ["refs", "a", "src/a.ts", "src/b.ts"],
      ["refs", "a", "b", "--offset", "5"],
      ["impl", "a", "b", "--offset", "5"],
      ["check", "a.ts", "--severity", "fatal"],
      ["check", "a.ts", "--severity"],
      ["refs", "a", "--snippets", "--no-snippets"],
      ["hover", "a", "--body"],
      ["def", "a", "b", "--offset", "5"],
      ["def", "a", "src/a.ts", "src/b.ts"],
      ["grep", "foo", "--include=*.ts"],
      ["grep", "foo", "--exclude", "*.test.ts"],
      ["grep", "foo", "--exclude-dir=dist"],
      ["grep", "foo", "src", "-g", "!*.test.*"],
      ["grep", "foo", "--glob", "*.ts"],
      ["grep", "foo", "--tests", "--no-tests"],
      ["def", "a", "--body", "--no-body"],
      ["grep", "foo", "--colour"],
      ["refs", "foo", "--include=src"],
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

  test("--offset and --limit go to refs; the paging hint works as a flag", async () => {
    const { sh, calls } = fake(["/w/src/a.ts"]);
    expect((await sh("refs", "a", "src/a.ts:3", "--offset=30", "--limit", "10")).code).toBe(0);
    expect(calls).toEqual([
      {
        tool: "refs",
        args: { file: "/w/src/a.ts", line: 3, symbol: "a", offset: 30, limit: 10 },
      },
    ]);
  });

  test("def --body asks for the default: the same call as without it", async () => {
    const { sh, calls } = fake(["/w/src/a.ts"]);
    const out = await sh("def", "a", "src/a.ts:3", "--body");
    expect(out.code).toBe(0);
    expect(out.stderr).toBe("");
    await sh("def", "a", "src/a.ts:3");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
  });

  test("a dry run reaches the tool; without the flag it writes", async () => {
    const { sh, calls } = fake(["/w/src/a.ts"]);
    await sh("rename", "a", "b", "src/a.ts:1", "--dry-run");
    await sh("mv", "src/a.ts", "src/b.ts", "--dry-run");
    await sh("mv", "src/a.ts", "src/b.ts");
    expect(calls.map((c) => (c.args as { dryRun: boolean }).dryRun)).toEqual([true, true, false]);
    expect(calls[1]).toEqual({
      tool: "mv",
      args: { file: "/w/src/a.ts", newPath: "/w/src/b.ts", dryRun: true },
    });
  });
});

describe("files of check", () => {
  test("any number of files: 21, or 60 from a shell glob, all go to check", async () => {
    for (const n of [21, 60]) {
      const files = Array.from({ length: n }, (_, i) => `f${i}.ts`);
      const { sh, calls } = fake(files.map((f) => `/w/${f}`));
      expect((await sh("check", ...files)).code).toBe(0);
      expect(calls).toEqual([{ tool: "check", args: { files: files.map((f) => `/w/${f}`) } }]);
    }
  });
});

describe("exit code of check", () => {
  const code = async (answer: ToolResult) =>
    (await fake(["/w/a.ts"], answer).sh("check", "a.ts", "--severity", "all")).code;

  test("0 without errors (also with warnings), 3 with errors, 1 wins over 3", async () => {
    expect(await code({ text: "clean: a.ts", data: { errors: 0, failures: [] } })).toBe(0);
    expect(await code({ text: "a.ts — 2 warnings", data: { errors: 0, failures: [] } })).toBe(0);
    expect(await code({ text: "a.ts — not finished", data: { errors: 0, failures: [] } })).toBe(0);
    expect(await code({ text: "a.ts — 1 error", data: { errors: 1, failures: [] } })).toBe(3);
    expect(
      await code({
        text: "a.ts — nope",
        isError: true,
        data: { errors: 0, failures: ["a.ts — nope"] },
      }),
    ).toBe(1);
    // One file failed, another has errors: exit 1, as `def a b` with one failed name.
    expect(
      await code({ text: "a.ts — 1 error", data: { errors: 1, failures: ["b.ts — nope"] } }),
    ).toBe(1);
  });
});

describe("the ports of the MCP-only capabilities", () => {
  const at = { file: "/w/src/a.ts", line: 3, symbol: "a" };

  test("each command reaches its core operation with its flags", async () => {
    const { sh, calls } = fake(["/w/src/a.ts"]);
    await sh("hover", "a", "src/a.ts:3");
    await sh("brief", "a", "src/a.ts:3", "--body");
    await sh("impl", "a", "src/a.ts:3", "--offset", "20");
    await sh("def", "a", "src/a.ts:3", "--type", "--offset=5");
    await sh("refs", "a", "src/a.ts:3", "--snippets", "--declaration");
    await sh("refs", "a", "src/a.ts:3", "--no-snippets");
    await sh("check", "src/a.ts", "b.ts", "--severity", "error");
    expect(calls).toEqual([
      { tool: "hover", args: { ...at, extra: true } },
      { tool: "brief", args: { ...at, body: true } },
      { tool: "def", args: { ...at, kind: "implementation", offset: 20 } },
      { tool: "def", args: { ...at, body: true, kind: "type", offset: 5 } },
      { tool: "refs", args: { ...at, snippets: true, includeDeclaration: true } },
      { tool: "refs", args: { ...at, snippets: false } },
      { tool: "check", args: { files: ["/w/src/a.ts", "/w/b.ts"], severity: "error" } },
    ]);
  });

  test("every core call carries the root and the working directory", async () => {
    const seen: unknown[] = [];
    const out = await runShell(
      {
        core: {
          run: async (_tool, _args, opts) => {
            seen.push(opts);
            return { text: "answer" };
          },
        },
        cwd: "/w/src",
        version: "0",
        exists: async (p) => p === "/w/.git" || p === "/w/src/a.ts",
        readText: async () => undefined,
        realpath: async (p) => p,
      },
      ["outline", "a.ts"],
    );
    expect(out.code).toBe(0);
    expect(seen).toEqual([{ root: "/w", cwd: "/w/src" }]);
  });

  test("a place with a column: that position, with no symbol search", async () => {
    const line = "export const a = b(a, a);";
    const deps = (text: string) => {
      const calls: unknown[] = [];
      const d: ShellDeps = {
        core: {
          run: async (_tool, args) => {
            calls.push(args);
            return { text: "answer" };
          },
        },
        cwd: "/w",
        version: "0",
        exists: async (p) => p === "/w/.git" || p === "/w/src/a.ts",
        readText: async () => text,
        realpath: async (p) => p,
      };
      return { calls, d };
    };
    const ok = deps(`one\ntwo\n${line}\n`);
    expect((await runShell(ok.d, ["refs", "a", "src/a.ts:3:20"])).code).toBe(0);
    expect(ok.calls).toEqual([{ file: "/w/src/a.ts", line: 3, column: 20 }]);
    const bad = deps(`one\ntwo\n${line}\n`);
    expect(await runShell(bad.d, ["refs", "a", "src/a.ts:3:9"])).toEqual({
      stdout: "",
      stderr: 'column 9 of src/a.ts:3 is not inside "a"; it is at cols 14, 20, 23',
      code: 1,
    });
    expect(bad.calls).toEqual([]);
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
    expect(calls.map((c) => c.tool)).toEqual(["symbols"]);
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

  test("an error keeps its second line", async () => {
    const { sh } = fake(["/w/a.ts"], { text: "first\nsecond", isError: true });
    const out = await sh("outline", "a.ts");
    expect(out).toEqual({ stdout: "", stderr: "first\nsecond", code: 1 });
    expect(stderrText(out)).toBe("groot: first\ngroot: second\n");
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

describe("the instructions block", () => {
  const read = (rel: string) => readFileSync(join(root, rel), "utf8");
  const block = renderInstructions();

  test("groot instructions prints the shipped file (node dist/groot.js instructions > skills/groot/shell-instructions.md)", async () => {
    expect(await fake().sh("instructions")).toEqual({ stdout: block, stderr: "", code: 0 });
    expect(read("skills/groot/shell-instructions.md")).toBe(block);
    golden("instructions", block);
  });

  test("there is no MCP form: --mcp is an unknown flag", async () => {
    const res = await fake().sh("instructions", "--mcp");
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('unknown flag "--mcp"');
    expect(res.stdout).toBe("");
  });

  test("the README and CLAUDE.md hold the block verbatim", () => {
    expect(read("README.md")).toContain(block);
    expect(read("CLAUDE.md")).toContain(block);
  });

  test("header, intro, swaps, the idea, the rule, Commands:, one line per command, facts, --help last", () => {
    const lines = block.trimEnd().split("\n");
    const swaps = INSTRUCTION_SWAPS.length;
    const cmds = INSTRUCTION_LINES.length;
    expect(lines[0]).toBe(INSTRUCTIONS_HEADER);
    expect(lines[1]).toBe(INSTRUCTIONS_INTRO);
    expect(swaps).toBe(5);
    for (const l of lines.slice(2, 2 + swaps)) expect(l).toMatch(/^- `[^`]+`.* → `groot [^`]+`/);
    expect(lines[2 + swaps]).toBe(INSTRUCTION_IDEA);
    expect(INSTRUCTION_IDEA).toContain("line ranges");
    expect(lines[3 + swaps]).toBe(INSTRUCTION_RULE);
    expect(INSTRUCTION_RULE).toStartWith("Before you change or delete a function");
    expect(INSTRUCTION_RULE).toContain("`groot refs <name>`");
    expect(INSTRUCTION_RULE).toContain("`groot refs <name> --tests`");
    expect(lines[4 + swaps]).toBe("Commands:");
    const commandLines = lines.slice(5 + swaps, 5 + swaps + cmds);
    for (const l of commandLines) expect(l).toMatch(/^- `groot [^`]+` - \S/);
    // `status` is in --help only: the block is paid for in every session.
    for (const c of Object.keys(COMMANDS).filter((c) => c !== "instructions" && c !== "status"))
      expect(commandLines.filter((l) => l.startsWith(`- \`groot ${c} `))).toHaveLength(1);
    expect(lines.slice(5 + swaps + cmds)).toEqual(INSTRUCTION_FACTS.map((f) => `- ${f}`));
    expect(block).toContain("no `| head`");
    expect(block).toContain("unless `--tests`");
    expect(block).toContain("exit code 2");
    expect(block).toContain("`groot def A; groot refs B`");
    expect(lines.at(-1)).toBe("- `groot --help` - all options");
    expect(block).not.toContain("groot instructions");
    expect(encode(block).length).toBeLessThanOrEqual(INSTRUCTIONS_BUDGET);
  });

  test("every command is kept, also brief, hover and impl; no swap replaces a sed -n range read alone", () => {
    for (const c of ["brief", "hover", "impl"]) expect(block).toContain(`- \`groot ${c} `);
    // Only the search-then-read pair for one symbol is swapped: `rg -n X a.ts`, then `sed -n`.
    const withSed = INSTRUCTION_SWAPS.filter((l) => l.split("→")[0]?.includes("sed -n"));
    expect(withSed).toHaveLength(1);
    expect(withSed[0]).toStartWith("`rg -n X a.ts`, then `sed -n`");
    expect(withSed[0]).toEndWith("→ `groot def X`");
  });

  test("every command line, the groot side of every swap and the rule is a command and flags that the table knows", () => {
    const groot = [
      ...INSTRUCTION_LINES.map((l) => [...l.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string)),
      ...INSTRUCTION_SWAPS.map((l) =>
        [...(l.split("→")[1] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1] as string),
      ),
      [...INSTRUCTION_RULE.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string),
    ];
    for (const code of groot) {
      const cmd = /^groot ([a-z]+)/.exec(code[0] ?? "")?.[1] as string;
      const spec = COMMANDS[cmd];
      expect(`${cmd}: ${spec !== undefined}`).toBe(`${cmd}: true`);
      for (const c of code)
        for (const f of c.matchAll(/--([a-z][a-z-]*)/g))
          expect(spec?.flags).toContain(f[1] as string);
    }
  });

  test("no line names a tool of the old API or a path", () => {
    expect(block).not.toMatch(/lsp_|symbol_brief|groot_guide|\/Users\//);
  });
});

describe("ready commands are quoted", () => {
  test("the symbols hint quotes a name the shell would change", () => {
    expect(noSymbol("$state", "$state")).toBe(
      `no symbol named "$state"; try: groot symbols '$state'`,
    );
    expect(noSymbolCut("a b", "a b")).toEndWith("try: groot symbols 'a b'");
  });
});
