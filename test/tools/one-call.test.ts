// one-call-answers with the fake server: bodies and enclosing names, request by request.
import { afterEach, describe, expect, test } from "bun:test";
import { fileArg } from "../../src/core/args";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import { allTools } from "../../src/tools";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { FakeOptions } from "../fake-lsp/provider";
import type { Scenario } from "../fake-lsp/server";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/** Test-only tool: the fake server's state. */
const stateTool: ToolSpec = {
  name: "fake_state",
  description: "",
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

function setup(scenario: Scenario, files: Record<string, string>, opts: FakeOptions = {}) {
  const env: TestEnv = makeEnv({ diagnosticsMs: 0, ...scenario }, { quietMs: 50, ...opts });
  cleanups.push(() => env.cleanup());
  env.file("fake.root", "");
  for (const [rel, text] of Object.entries(files)) env.file(rel, text);
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, stateTool],
  });
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: env.root });
  const symbolFiles = async () =>
    (
      JSON.parse((await call("fake_state", { file: "a.fake" })).text) as { symbolUris: string[] }
    ).symbolUris.map((u) => u.slice(u.lastIndexOf("/") + 1));
  return { env, call, symbolFiles };
}

const B_TEXT = "zero\none\ntwo\n    def target():\n        body1\n        body2\nafter\n";

describe("body with the fake server", () => {
  const bSymbols = { "b.fake": [sym("target", 12, 3, 3, 5)] };

  test("the target file is synced without a second readiness wait", async () => {
    // Loading never ends, so every readiness wait takes the whole cap.
    const { call } = setup(
      {
        definitionUri: "{root}/b.fake",
        documentSymbolByFile: bSymbols,
        progress: [{ beginMs: 0, endMs: null }],
      },
      { "a.fake": "one two\n", "b.fake": B_TEXT },
      { capMs: 400 },
    );
    const args = { file: "a.fake", line: 1, symbol: "one" };
    await call("lsp_definition", args); // starts the server
    const t1 = Date.now();
    await call("lsp_definition", args);
    const plainMs = Date.now() - t1;
    const t0 = Date.now();
    const res = await call("lsp_definition", { ...args, body: true });
    // A second wait would add the whole cap.
    expect(Date.now() - t0).toBeLessThan(plainMs + 250);
    expect(res.text.split("\n").slice(0, 4)).toEqual([
      "one → b.fake:4:5 (lines 4-6)",
      "      def target():",
      "          body1",
      "          body2",
    ]);
  }, 20_000);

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
  }, 20_000);

  test("a library target", async () => {
    const { call } = setup({ definitionUri: "jdt://contents/List.class" }, { "a.fake": "one\n" });
    const res = await call("lsp_definition", {
      file: "a.fake",
      line: 1,
      symbol: "one",
      body: true,
    });
    expect(res.text.split("\n").at(-1)).toBe("(no body: library source)");
  }, 20_000);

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
  }, 20_000);
});
