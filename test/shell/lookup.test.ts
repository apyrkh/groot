// Name lookup and flags of the shell command against a stub core: no language server.
import { describe, expect, test } from "bun:test";
import type { ToolResult } from "../../src/core/tool-core";
import { runShell, type ShellDeps } from "../../src/shell/shell";
import type { SymbolMatch } from "../../src/tools/workspace-symbol";

const match = (file: string, line: number, name = "get"): SymbolMatch => ({
  name,
  label: "function",
  path: file,
  line,
  file: `/w/${file}`,
  lineText: "",
  tier: 2,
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
    await runShell({ ...deps, identifierChars: () => "\\w$" }, ["refs", "get", "a.ts"]);
    expect(runs).toHaveLength(1); // only the second `get`
    runs.length = 0;
    await runShell(deps, ["refs", "get", "a.ts"]);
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

  test("a path, or a new path in a folder of the root, is shown from the working directory", async () => {
    expect(await errorOf("rename refused: src/a.ts changed on disk")).toBe(
      "rename refused: a.ts changed on disk",
    );
    expect(await errorOf("newPath exists: lib/new.ts")).toBe("newPath exists: ../lib/new.ts");
  });

  test("a package name, a URL or a word with a slash stays as it is", async () => {
    const text =
      "not found. Install it: npm i -D @vtsls/language-server (see https://x.dev/a and/or b)";
    expect(await errorOf(text)).toBe(text);
  });
});
