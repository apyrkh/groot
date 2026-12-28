// Name lookup and flags of the shell command against a stub core: no language server.
import { describe, expect, test } from "bun:test";
import type { ToolResult } from "../../src/core/tool-core";
import { runShell, type ShellDeps } from "../../src/shell/shell";
import type { SymbolMatch } from "../../src/tools/workspace-symbol";

const match = (
  file: string,
  line: number,
  name = "get",
  kind: "top" | "member" | "nested" = name.includes(".") ? "nested" : "top",
): SymbolMatch => ({
  name,
  label: kind === "member" ? "property" : "function",
  path: file,
  line,
  file: `/w/${file}`,
  lineText: "",
  tier: 2,
  member: kind === "member",
  topLevel: kind === "top",
});

/** A core that answers the workspace search with `exact`, and records the other calls. */
function stub(exact: SymbolMatch[], exactCut: boolean) {
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  const deps: ShellDeps = {
    core: {
      async run(tool, args): Promise<ToolResult> {
        calls.push({ tool, args: args as Record<string, unknown> });
        if (tool === "lsp_workspace_symbol")
          return {
            text: "",
            data: { entries: exact.slice(0, 1), total: exact.length, notes: [], exact, exactCut },
          };
        return { text: "answer" };
      },
    },
    cwd: "/w",
    version: "0.0.0",
    exists: async () => true,
    readText: async () => "",
    realpath: async (p) => p,
  };
  return { deps, calls };
}

describe("at", () => {
  test("a line outside every symbol says when tests may be missing", async () => {
    const { deps } = stub([], false);
    const testsNote = "(tests may be missing, see line 1: no ranges)";
    const data = { path: "/w/a.test.ts", lines: ['test("x", f);', ""], nodes: [], testsNote };
    deps.core.run = async () => ({ text: "", data });
    expect(await runShell(deps, ["at", "a.test.ts:1"])).toEqual({
      stdout: `a.test.ts:1 → top level, outside every symbol\n  test("x", f);\n${testsNote}\n`,
      stderr: "",
      code: 0,
    });
  });
});

describe("exact-name lookup", () => {
  test("every exact match is listed, whatever the tool limit", async () => {
    const exact = Array.from({ length: 130 }, (_, i) => match(`src/f${i}.ts`, 1));
    const { deps } = stub(exact, false);
    const out = await runShell(deps, ["refs", "get"]);
    expect(out.code).toBe(2);
    expect(out.stdout.split("\n")[0]).toBe('130 matches for "get"; run one:');
  });

  test("a cut search says so in the header", async () => {
    const exact = [match("src/a.ts", 1), match("src/b.ts", 1)];
    const { deps } = stub(exact, true);
    const out = await runShell(deps, ["def", "get"]);
    expect(out.code).toBe(2);
    expect(out.stdout.split("\n")[0]).toBe(
      'at least 2 matches for "get"; the search was cut, so more may exist; run one:',
    );
  });

  test("a cut search with one match is still a list, never an answer", async () => {
    const { deps, calls } = stub([match("src/a.ts", 1)], true);
    const out = await runShell(deps, ["refs", "get"]);
    expect(out.code).toBe(2);
    expect(calls.map((c) => c.tool)).toEqual(["lsp_workspace_symbol"]);
  });

  test("rename refuses on a cut search and writes nothing", async () => {
    const { deps, calls } = stub([match("src/a.ts", 1)], true);
    const out = await runShell(deps, ["rename", "get", "fetch"]);
    expect(out.code).toBe(2);
    expect(out.stdout).toContain('at least 1 match for "get"');
    expect(calls.some((c) => c.tool === "lsp_rename")).toBe(false);
  });

  test("a cut search with no match for the given name is not 'no symbol'", async () => {
    const { deps } = stub([match("src/a.ts", 1, "Other.get")], true);
    const out = await runShell(deps, ["refs", "Job.get"]);
    expect(out.code).toBe(1);
    expect(out.stderr).toStartWith('no symbol named "Job.get" in the part of the search that ran');
  });
});

describe("--offset", () => {
  test("0 is accepted, as no offset", async () => {
    const { deps, calls } = stub([match("src/a.ts", 1)], false);
    const out = await runShell(deps, ["refs", "get", "--offset", "0"]);
    expect(out.code).toBe(0);
    expect(calls.at(-1)?.args).not.toHaveProperty("offset");
    expect((await runShell(deps, ["refs", "get", "--offset=0"])).code).toBe(0);
  });

  test("a negative offset and a zero limit are errors", async () => {
    const { deps } = stub([match("src/a.ts", 1)], false);
    expect((await runShell(deps, ["refs", "get", "--offset=-1"])).stderr).toBe(
      "--offset needs a non-negative integer",
    );
    expect((await runShell(deps, ["refs", "get", "--limit", "0"])).stderr).toBe(
      "--limit needs a positive integer",
    );
  });
});

describe("the identifier characters come from the language", () => {
  test("a name next to `$` is not the name when the language says `$` is part of names", async () => {
    const runs: unknown[] = [];
    const deps: ShellDeps = {
      core: {
        async run(tool, args): Promise<ToolResult> {
          if (tool === "lsp_workspace_symbol")
            return {
              text: "",
              data: { entries: [], total: 0, notes: [], exact: [], exactCut: false },
            };
          runs.push(args);
          return { text: "x", data: { places: [] } };
        },
      },
      cwd: "/w",
      version: "0.0.0",
      exists: async () => true,
      readText: async () => "$get get\n",
      realpath: async (p) => p,
    };
    await runShell({ ...deps, identifierChars: () => "\\w$" }, ["refs", "get", "./a.ts"]);
    expect(runs).toHaveLength(1); // only the second `get`
    runs.length = 0;
    await runShell(deps, ["refs", "get", "./a.ts"]);
    expect(runs).toHaveLength(2); // default: `$get` also matches
  });
});

describe("a dotted name in a file after a cut search", () => {
  test("the declarations found in the file are listed with the cut header", async () => {
    const { deps } = stub([match("src/a.ts", 3, "Job.get"), match("src/b.ts", 1, "Job.get")], true);
    const out = await runShell(deps, ["refs", "Job.get", "src/a.ts"]);
    expect(out.code).toBe(2);
    expect(out.stdout.split("\n")).toEqual([
      'at least 1 match for "Job.get"; the search was cut, so more may exist; run one:',
      "groot refs Job.get src/a.ts:3   # Job.get",
      "",
    ]);
  });

  test("none found: the error says the search was cut, not that there is no declaration", async () => {
    const { deps } = stub([match("src/b.ts", 1, "Job.get")], true);
    const out = await runShell(deps, ["refs", "Job.get", "src/a.ts"]);
    expect(out.code).toBe(1);
    expect(out.stderr).toBe(
      'the search for "Job.get" was cut, so its declarations in src/a.ts are not known; give src/a.ts:<line>',
    );
  });
});

describe("paths in a tool error, from a subfolder", () => {
  const onDisk = new Set(["/w/.git", "/w/src", "/w/src/a.ts", "/w/lib"]);
  const deps: ShellDeps = {
    core: { run: async (): Promise<ToolResult> => ({ text: "", isError: true }) },
    cwd: "/w/src",
    version: "0.0.0",
    exists: async (p) => onDisk.has(p),
    readText: async () => "",
    realpath: async (p) => p,
  };
  const errorOf = async (text: string) =>
    (
      await runShell(
        { ...deps, core: { run: async (): Promise<ToolResult> => ({ text, isError: true }) } },
        ["outline", "a.ts"],
      )
    ).stderr;

  test("the shell prints an error of the core as it is: no pass rewrites its paths", async () => {
    // The core prints paths from the working directory itself (see test/shell/resolve.test.ts).
    for (const text of [
      "rename refused: src/a.ts changed on disk",
      "the target exists: lib/new.ts",
      "not found. Install it: npm i -D @vtsls/language-server (see https://x.dev/a and/or b)",
    ])
      expect(await errorOf(text)).toBe(text);
  });
});

describe("groot def with several names: which argument is a file", () => {
  /**
   * A core that finds one declaration per name, in a file named after it: none for a name
   * that starts with `no`, two for `twice`, `add` as `Store.add` and `ts` as `event.ts`.
   */
  function grammar(onDisk: readonly string[], folders: readonly string[] = []) {
    const asked: string[] = [];
    const deps: ShellDeps = {
      core: {
        async run(tool, args): Promise<ToolResult> {
          const a = args as Record<string, unknown>;
          if (tool === "lsp_workspace_symbol") {
            const name = a.query as string;
            const exact = name.startsWith("no")
              ? []
              : name === "twice"
                ? [match("src/a.ts", 1, name), match("src/b.ts", 1, name)]
                : [match(`src/${name}.ts`, 1, { add: "Store.add", ts: "event.ts" }[name] ?? name)];
            return { text: "", data: { entries: [], total: 0, notes: [], exact, exactCut: false } };
          }
          asked.push(`${String(a.file).replace("/w/", "")}:${a.line}`);
          return { text: `def ${String(a.file).replace("/w/", "")}:${a.line}` };
        },
      },
      cwd: "/w",
      version: "0.0.0",
      exists: async (p) => p === "/w/.git" || onDisk.includes(p) || folders.includes(p),
      isFile: async (p) => onDisk.includes(p),
      readText: async () => "",
      realpath: async (p) => p,
    };
    return { asked, sh: (...argv: string[]) => runShell(deps, argv) };
  }

  test("a dotted name and a `$` name are names; a path with a line is a file", async () => {
    const { asked, sh } = grammar(["/w/src/x.ts"]);
    const out = await sh("def", "Store.add", "$state", "run", "src/x.ts:7");
    expect(out.code).toBe(0);
    expect(asked).toEqual(["src/add.ts:1", "src/$state.ts:1", "src/x.ts:7"]);
    expect(out.stdout).toBe("def src/add.ts:1\n\ndef src/$state.ts:1\n\ndef src/x.ts:7\n");
  });

  test("a name equal to an existing file name is a name; ./ makes it the file", async () => {
    const { asked, sh } = grammar(["/w/build"]);
    // Only the text decides: the same command means the same in every folder.
    const out = await sh("def", "run", "build", "--no-body");
    expect(out.code).toBe(0);
    expect(asked).toEqual(["src/run.ts:1", "src/build.ts:1"]);
    // `./build` has a slash: it is the file of `run`, which declares no `run`.
    const file = await sh("def", "run", "./build", "--no-body");
    expect(file.stderr).toBe('no declaration or use of "run" in ./build; give ./build:<line>');
    expect(file.code).toBe(1);
  });

  test("a folder is not a file: `build` after a name is a name", async () => {
    const { asked, sh } = grammar([], ["/w/build"]);
    const out = await sh("def", "run", "build", "--no-body");
    expect(out.code).toBe(0);
    expect(asked).toEqual(["src/run.ts:1", "src/build.ts:1"]);
  });

  test("a missing file with a slash or a line is a file, with its error", async () => {
    const { sh } = grammar([]);
    expect(await sh("def", "run", "nope.ts:3")).toEqual({
      stdout: "",
      stderr: "file not found: nope.ts",
      code: 1,
    });
    const out = await sh("def", "run", "src/nope", "go");
    expect(out.stderr).toBe("file not found: src/nope");
    expect(out.stdout).toBe("def src/go.ts:1\n");
    expect(out.code).toBe(1);
  });

  test("a dotted name that ends like a file is a name, whether or not that file exists", async () => {
    const { asked, sh } = grammar([]);
    // First argument: always a name. Later: no such file, so a name too.
    const out = await sh("def", "event.ts", "run", "event.ts");
    expect(out.code).toBe(0);
    expect(asked).toEqual(["src/ts.ts:1", "src/run.ts:1", "src/ts.ts:1"]);
    // A missing bare file name is read as a name, by the same rule.
    const missing = await sh("def", "run", "nope.ts");
    expect(missing.stdout).toBe("def src/run.ts:1\n");
    expect(missing.stderr).toBe('no symbol named "nope.ts"; try: groot symbols ts');
    expect(missing.code).toBe(1);
    // The same argument when the file exists is still a name.
    const onDisk = grammar(["/w/event.ts"]);
    expect((await onDisk.sh("def", "run", "event.ts")).code).toBe(0);
    expect(onDisk.asked).toEqual(["src/run.ts:1", "src/ts.ts:1"]);
  });

  test("a file name without a slash that is no symbol: the error says how to write the file", async () => {
    const { sh } = grammar(["/w/index.ts"]);
    const out = await sh("def", "run", "index.ts");
    expect(out.stdout).toBe("def src/run.ts:1\n");
    expect(out.stderr).toBe(
      'no symbol named "index.ts"; try: groot symbols ts; for the file, write ./index.ts',
    );
    expect(out.code).toBe(1);
    // A place with a column is a place too.
    const col = grammar(["/w/src/x.ts"]);
    expect((await col.sh("def", "run", "src/x.ts:7:3", "go")).code).toBe(0);
    expect(col.asked).toEqual(["src/x.ts:7", "src/go.ts:1"]);
  });

  test("the first argument is a name; a file after a file is an error before any call", async () => {
    const { asked, sh } = grammar(["/w/src/a.ts", "/w/src/b.ts"]);
    expect((await sh("def", "src/a.ts")).stderr).toBe(
      'no symbol named "src/a.ts"; try: groot symbols ts',
    );
    const out = await sh("def", "run", "src/a.ts", "src/b.ts");
    expect(out).toEqual({
      stdout: "",
      stderr:
        "src/b.ts is a file with no name before it; usage: groot def <name> [<place>] [<name> [<place>] …] [--no-body] [--type] [--offset N]",
      code: 1,
    });
    expect(asked).toEqual([]);
  });

  test("exit codes: 2 when a name gave a list and none failed, 1 when one failed", async () => {
    const { sh } = grammar([]);
    expect((await sh("def", "run", "go")).code).toBe(0);
    const listed = await sh("def", "run", "twice");
    expect(listed.code).toBe(2);
    expect(listed.stdout).toBe(
      'def src/run.ts:1\n\n2 matches for "twice"; run one:\ngroot def twice src/a.ts:1   # twice\ngroot def twice src/b.ts:1   # twice\n',
    );
    const failed = await sh("def", "twice", "noName", "run");
    expect(failed.code).toBe(1);
    expect(failed.stderr).toBe('no symbol named "noName"; try: groot symbols noName');
  });
});

describe("declaration first", () => {
  const fn: SymbolMatch = { ...match("src/a.ts", 3, "hiddenIds"), tier: 1 };
  const filters = match("src/b.ts", 2, "Filters.hiddenIds", "member");
  const prefs = match("src/b.ts", 5, "Prefs.hiddenIds", "member");

  test("one function and two properties: the function's answer and the members note", async () => {
    const { deps, calls } = stub([filters, fn, prefs], false);
    const out = await runShell(deps, ["def", "hiddenIds"]);
    expect(out).toEqual({
      stdout:
        "answer\nalso members: Filters.hiddenIds → groot def hiddenIds src/b.ts:2; Prefs.hiddenIds → groot def hiddenIds src/b.ts:5\n",
      stderr: "",
      code: 0,
    });
    expect(calls.at(-1)?.args).toMatchObject({ file: "/w/src/a.ts", line: 3 });
  });

  test("one member: the note says so; the user's flags are kept", async () => {
    const { deps } = stub([fn, filters], false);
    const out = await runShell(deps, ["refs", "hiddenIds", "--no-snippets"]);
    expect(out.stdout).toBe(
      "answer\nalso a member: Filters.hiddenIds → groot refs hiddenIds src/b.ts:2 --no-snippets\n",
    );
    expect(out.code).toBe(0);
  });

  test("brief and hover answer the same way", async () => {
    for (const cmd of ["brief", "hover"]) {
      const { deps } = stub([fn, filters], false);
      const out = await runShell(deps, [cmd, "hiddenIds"]);
      expect(out.code).toBe(0);
      expect(out.stdout).toEndWith(
        `also a member: Filters.hiddenIds → groot ${cmd} hiddenIds src/b.ts:2\n`,
      );
    }
  });

  test("more than three members: three by rank, then a count with the symbols command", async () => {
    const members = [16, 2, 13, 8, 5].map((l) => match("src/b.ts", l, `M${l}.hiddenIds`, "member"));
    const { deps } = stub([...members, fn], false);
    const out = await runShell(deps, ["def", "hiddenIds"]);
    expect(out.stdout.split("\n").at(-2)).toBe(
      "also members: M2.hiddenIds → groot def hiddenIds src/b.ts:2; M5.hiddenIds → groot def hiddenIds src/b.ts:5; M8.hiddenIds → groot def hiddenIds src/b.ts:8; +2 more → groot symbols hiddenIds",
    );
  });

  test("the rule holds for the declarations in one given file", async () => {
    const inA = match("src/a.ts", 9, "Box.hiddenIds", "member");
    const { deps, calls } = stub([fn, inA], false);
    const out = await runShell(deps, ["def", "hiddenIds", "src/a.ts"]);
    expect(out.code).toBe(0);
    expect(out.stdout).toEndWith("also a member: Box.hiddenIds → groot def hiddenIds src/a.ts:9\n");
    expect(calls.at(-1)?.args).toMatchObject({ file: "/w/src/a.ts", line: 3 });
  });

  test("two top-level declarations and a member stay a list", async () => {
    const { deps } = stub([fn, match("src/c.ts", 1, "hiddenIds"), filters], false);
    const out = await runShell(deps, ["def", "hiddenIds"]);
    expect(out.code).toBe(2);
    expect(out.stdout).toStartWith('3 matches for "hiddenIds"; run one:');
  });

  test("a declaration that is not exported or is in a test (a local in a callback) stays a list", async () => {
    for (const tier of [2, 3] as const) {
      const local: SymbolMatch = { ...match("test/a.test.ts", 9, "hiddenIds"), tier };
      const { deps } = stub([local, filters], false);
      expect((await runShell(deps, ["def", "hiddenIds"])).code).toBe(2);
    }
  });

  test("a namespace function is not a member: the list", async () => {
    const { deps } = stub([fn, match("src/c.ts", 2, "NS.hiddenIds")], false);
    expect((await runShell(deps, ["def", "hiddenIds"])).code).toBe(2);
  });

  test("a cut search stays a list", async () => {
    const { deps } = stub([fn, filters], true);
    expect((await runShell(deps, ["def", "hiddenIds"])).code).toBe(2);
  });

  test("rename and impl keep the list", async () => {
    for (const argv of [
      ["rename", "hiddenIds", "hiddenKeys"],
      ["impl", "hiddenIds"],
    ]) {
      const { deps, calls } = stub([fn, filters], false);
      const out = await runShell(deps, argv);
      expect(out.code).toBe(2);
      expect(out.stdout).toStartWith('2 matches for "hiddenIds"; run one:');
      expect(calls.map((c) => c.tool)).toEqual(["lsp_workspace_symbol"]);
    }
  });
});
