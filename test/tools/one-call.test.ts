// one-call-answers with the fake server: bodies and enclosing names, request by request.
import { afterEach, describe, expect, test } from "bun:test";
import { fileArg } from "../../src/core/args";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import type { Clock } from "../../src/lsp/readiness";
import type { LanguageProvider } from "../../src/providers/types";
import { allTools } from "../../src/tools";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { FakeOptions } from "../fake-lsp/provider";
import type { Scenario } from "../fake-lsp/server";
import { WatchedClock } from "../lsp/fake-clock";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Test-only tool: the fake server's state. */
const stateTool: ToolSpec = {
  name: "fake_state",
  args: [fileArg],
  async run(ctx, args) {
    const s = await ctx.server(args.file as string);
    return { text: JSON.stringify(await s.handle.request("fake/state")) };
  },
};

const range = (a: number, b: number, ca = 0, cb = 1) => ({
  start: { line: a, character: ca },
  end: { line: b, character: cb },
});
const sym = (name: string, kind: number, at: number, a: number, b: number, children = []) => ({
  name,
  kind,
  range: range(a, b),
  selectionRange: range(at, at, 4, 4 + name.length),
  children,
});

function setup(
  scenario: Scenario,
  files: Record<string, string>,
  opts: FakeOptions = {},
  requestMs?: number,
  clock?: Clock,
) {
  const env: TestEnv = makeEnv({ diagnosticsMs: 0, ...scenario }, { quietMs: 50, ...opts });
  cleanups.push(() => env.cleanup());
  env.file("fake.root", "");
  for (const [rel, text] of Object.entries(files)) env.file(rel, text);
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, stateTool],
    ...(requestMs ? { timeouts: { requestMs } } : {}),
    ...(clock ? { clock } : {}),
  });
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: env.root });
  const state = async () =>
    JSON.parse((await call("fake_state", { file: "a.fake" })).text) as {
      symbolUris: string[];
      openDocs: string[];
    };
  const base = (u: string) => u.slice(u.lastIndexOf("/") + 1);
  const symbolFiles = async () => (await state()).symbolUris.map(base);
  const openFiles = async () => (await state()).openDocs.map(base);
  return { env, call, symbolFiles, openFiles };
}

const B_TEXT = "zero\none\ntwo\n    def target():\n        body1\n        body2\nafter\n";

describe("body with the fake server", () => {
  const bSymbols = { "b.fake": [sym("target", 12, 3, 3, 5)] };

  test("the target file is synced without a second readiness wait", async () => {
    // Loading never ends, so every readiness wait takes the whole cap.
    const clock = new WatchedClock(400);
    const { call } = setup(
      {
        definitionUri: "{root}/b.fake",
        documentSymbolByFile: bSymbols,
        progress: [{ beginMs: 0, endMs: null }],
      },
      { "a.fake": "one two\n", "b.fake": B_TEXT },
      { capMs: 400 },
      undefined,
      clock,
    );
    const args = { file: "a.fake", line: 1, symbol: "one" };
    await call("lsp_definition", args); // starts the server
    const before = clock.started;
    const res = await call("lsp_definition", { ...args, body: true });
    expect(clock.started - before).toBe(1);
    expect(res.text.split("\n").slice(0, 4)).toEqual([
      "one → b.fake:4:5 (lines 4-6)",
      "      def target():",
      "          body1",
      "          body2",
    ]);
  });

  test("no symbol at the target, and no documentSymbol support", async () => {
    const files = { "a.fake": "one two\n", "b.fake": B_TEXT };
    const note = "(no body: the server has no symbol at the definition)";
    const other = setup({ definitionUri: "{root}/b.fake", documentSymbol: [] }, files);
    const args = { file: "a.fake", line: 1, symbol: "one", body: true };
    expect((await other.call("lsp_definition", args)).text).toBe(
      `one → b.fake:4:5\n  def target():\n${note}`,
    );
    const none = setup({ definitionUri: "{root}/b.fake" }, files);
    expect((await none.call("lsp_definition", args)).text.split("\n").at(-1)).toBe(note);
  });

  test("a library target", async () => {
    const { call } = setup({ definitionUri: "jdt://contents/List.class" }, { "a.fake": "one\n" });
    const res = await call("lsp_definition", {
      file: "a.fake",
      line: 1,
      symbol: "one",
      body: true,
    });
    expect(res.text.split("\n").at(-1)).toBe("(no body: library source)");
  });

  test("symbol_brief: the body in place of the signature", async () => {
    const { call } = setup(
      { definitionUri: "{root}/b.fake", documentSymbolByFile: bSymbols },
      { "a.fake": "one two\n", "b.fake": B_TEXT },
    );
    const res = await call("symbol_brief", { file: "a.fake", line: 1, symbol: "one", body: true });
    expect(res.text.split("\n").slice(0, 4)).toEqual([
      "one — b.fake:4:5 (lines 4-6)",
      "      def target():",
      "          body1",
      "          body2",
    ]);
  });
});

describe("enclosing names with the fake server", () => {
  const files = {
    "a.fake": "one two\n",
    "b.fake": "import one\n",
    "c.fake": "x\nfn:\n  one\n",
    "d.fake": "one\n",
  };
  const referencesIn = [
    { file: "b.fake", line: 0, character: 7 },
    { file: "c.fake", line: 2, character: 2 },
    { file: "d.fake", line: 0 },
  ];
  const args = { file: "a.fake", line: 1, symbol: "one", limit: 2, snippets: false };

  test("symbols for the page's files only, none for an import-only file", async () => {
    const { call, symbolFiles, openFiles } = setup(
      {
        referencesIn,
        documentSymbolByFile: { "c.fake": [sym("fn", 12, 1, 1, 2)], "d.fake": [] },
      },
      files,
      { importLine: true },
    );
    const res = await call("lsp_references", args);
    expect(res.text).toBe(
      "one: 3 refs in 3 files (showing 1-2)\nb.fake  1:8\nc.fake  fn 3:3\n+1 more → --offset 2",
    );
    expect(await symbolFiles()).toEqual(["c.fake"]);
    // The file was opened for its symbols only, and closed again.
    expect(await openFiles()).toEqual(["a.fake"]);
  });

  test("a failed symbols request leaves the names out", async () => {
    const { call } = setup({ referencesIn, documentSymbolError: true }, files, {
      importLine: true,
    });
    const res = await call("lsp_references", args);
    expect(res.isError).toBeUndefined();
    expect(res.text.split("\n")[2]).toBe("c.fake  3:3");
  });

  test("a symbols timeout stops the names: one wait, not one per file", async () => {
    const { call, symbolFiles } = setup(
      { referencesIn, documentSymbolHang: true },
      files,
      { importLine: false },
      300,
    );
    const res = await call("lsp_references", { ...args, limit: 3 });
    expect(res.isError).toBeUndefined();
    expect(res.text.split("\n").slice(1, 4)).toEqual(["b.fake  1:8", "c.fake  3:3", "d.fake  1:1"]);
    expect(await symbolFiles()).toEqual(["b.fake"]);
  });

  test("refs in tests without ranges: said, never `no test uses it`", async () => {
    const { env } = setup({ referencesIn, documentSymbol: [], selectionRange: "error" }, files);
    const provider: LanguageProvider = {
      ...env.provider,
      isTestFile: (path) => path !== "b.fake",
      outlineTestCalls: { find: () => [{ line: 0, character: 0 }], read: () => [] },
    };
    const { runtime, logger } = env;
    const core = createToolCore({ runtime, logger, providers: [provider], tools: allTools });
    cleanups.push(() => core.dispose());
    const res = await core.run("lsp_references", { ...args, tests: true }, { root: env.root });
    expect(res.text.split("\n")).toEqual([
      "one: 2 uses in 2 test files",
      "c.fake",
      "  tests not read: 3:3",
      "d.fake",
      "  tests not read: 1:1",
      "(direct uses only: a test that reaches it through another function is not listed)",
      "(tests not read in b.fake, c.fake, d.fake: the language server gave no ranges for them)",
    ]);
  });

  test("symbol_brief uses: the enclosing name, not the import line", async () => {
    const { call } = setup(
      { referencesIn, documentSymbolByFile: { "c.fake": [sym("fn", 12, 1, 1, 2)] } },
      files,
      { importLine: true },
    );
    const res = await call("symbol_brief", { file: "a.fake", line: 1, symbol: "one" });
    expect(res.text.split("\n").at(-1)).toBe(
      "3 refs in 3 files · uses: b.fake:1, c.fake:3 fn, d.fake:1",
    );
  });
});

test("default page: 69 refs fit on one page", async () => {
  const many = "one\n".repeat(69);
  const referencesIn = Array.from({ length: 69 }, (_, line) => ({ file: "m.fake", line }));
  const { call } = setup({ referencesIn }, { "a.fake": "one\n", "m.fake": many });
  const res = await call("lsp_references", { file: "a.fake", line: 1, symbol: "one" });
  const lines = res.text.split("\n");
  expect(lines[0]).toBe("one: 69 refs in 1 file");
  expect(lines).toHaveLength(3);
  expect(lines[2]).toBe("--snippets for source lines");
});
