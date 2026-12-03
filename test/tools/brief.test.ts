import { afterEach, describe, expect, test } from "bun:test";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { type BriefInput, formatBrief, splitHover } from "../../src/tools/format/brief";
import { symbolBriefTool } from "../../src/tools/symbol-brief";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

// ts-ls goldens and call patterns: the engine is pinned (tsgo has its own tests).
const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const root = "/repo";
const caller = (path: string, line: number, name?: string) => ({
  path: `${root}/${path}`,
  line,
  ...(name ? { name } : {}),
});
const base: BriefInput = {
  root,
  symbol: "parseConfig",
  at: { line: 3, column: 5 },
  def: { path: `${root}/src/config/parse.ts`, line: 42, column: 17 },
  moreDefs: 0,
  kind: "function",
  signature: "function parseConfig(raw: string, opts?: ParseOptions): Config",
  doc: "Parses raw config text. Throws ConfigError on invalid input.",
  refs: 23,
  files: 7,
  via: "callers",
  callers: [
    caller("src/cli.ts", 12, "main"),
    caller("src/server/boot.ts", 31, "boot"),
    caller("src/a.ts", 1, "a"),
    caller("src/b.ts", 2, "b"),
    caller("src/c.ts", 3, "c"),
    caller("src/d.ts", 4, "d"),
    caller("src/e.ts", 5, "e"),
    caller("src/f.ts", 6, "f"),
  ],
};

describe("formatBrief", () => {
  test("callers with a cut", () => expectGolden("fmt-brief-callers", formatBrief(base)));
  test("few callers, one ref, one file", () =>
    expectGolden(
      "fmt-brief-one",
      formatBrief({ ...base, refs: 1, files: 1, callers: base.callers.slice(0, 1) }),
    ));
  test("uses fallback", () =>
    expectGolden(
      "fmt-brief-uses",
      formatBrief({
        ...base,
        via: "uses",
        callers: base.callers.map((c) => ({ path: c.path, line: c.line })),
      }),
    ));
  test("uses with enclosing names", () =>
    expectGolden(
      "fmt-brief-uses-names",
      formatBrief({
        ...base,
        via: "uses",
        callers: base.callers.map((c, i) => (i % 2 === 0 ? c : { path: c.path, line: c.line })),
      }),
    ));
  test("no refs", () =>
    expectGolden("fmt-brief-none", formatBrief({ ...base, refs: 0, files: 0, callers: [] })));
  test("refs but no callers", () =>
    expectGolden("fmt-brief-nocallers", formatBrief({ ...base, refs: 2, files: 1, callers: [] })));
  test("no kind, no doc, more definitions", () =>
    expectGolden(
      "fmt-brief-bare",
      formatBrief({
        ...base,
        kind: undefined,
        doc: "",
        moreDefs: 2,
        refs: 0,
        files: 0,
        callers: [],
        notes: ["(server was still warming up)"],
      }),
    ));
  const body = (n: number) => ({
    startLine: 42,
    endLine: 41 + n,
    lines: [
      "export function parseConfig(raw: string, opts?: ParseOptions): Config {",
      ...Array.from({ length: n - 2 }, (_, i) => `  step${i}(raw);`),
      "}",
    ],
    members: false,
  });
  test("body: span, doc line, body instead of the signature", () =>
    expectGolden("fmt-brief-body", formatBrief({ ...base, body: body(12) })));
  test("body over the cap", () =>
    expectGolden("fmt-brief-body-cap", formatBrief({ ...base, body: body(70) })));
  test("no body", () =>
    expectGolden("fmt-brief-body-none", formatBrief({ ...base, noBody: "symbol" })));
  test("no definition", () =>
    expectGolden("fmt-brief-nodef", formatBrief({ ...base, def: undefined })));
});

describe("splitHover", () => {
  test("fenced markdown with docs and tags", () => {
    const text =
      "```typescript\nfunction sum(\n  a: number,\n): number\n```\n\nAdds. More.\n\n*@param* `a` — first";
    expect(splitHover(text)).toEqual({
      signature: "function sum( a: number, ): number",
      doc: "Adds. More.",
    });
  });
  test("plain text", () => {
    expect(splitHover("function f(): void\n\nDoes f.")).toEqual({
      signature: "function f(): void",
      doc: "Does f.",
    });
  });
  test("tag lines are not docs, empty text", () => {
    expect(splitHover("```ts\nconst x: 1\n```\n\n@deprecated").doc).toBe("");
    expect(splitHover("")).toEqual({ signature: "", doc: "" });
  });
  test("a markdown rule is not the doc line", () => {
    const text = "```python\n(function) def double(n: int) -> int\n```\n---\nTwice n.";
    expect(splitHover(text).doc).toBe("Twice n.");
    expect(splitHover("```python\nclass Shape()\n```\n---").doc).toBe("");
  });
});

describe("symbol_brief on the TS fixtures", () => {
  function setup(name: "single" | "monorepo") {
    const fx = copyFixture(name);
    const core = createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger, engine: "ts-ls" })],
      tools: allTools,
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    return (args: Record<string, unknown>) => core.run("symbol_brief", args, { root: fx.dir });
  }

  test("single package: same answer from the declaration, a use site and an import", async () => {
    const call = setup("single");
    const res = await call({ file: "src/index.ts", line: 3, symbol: "add" });
    expect(res.isError).toBeUndefined();
    expectGolden("single-brief-add", res.text);
    for (const at of [
      { file: "src/math.ts", line: 1, symbol: "add" },
      { file: "src/index.ts", line: 1, symbol: "add" },
    ])
      expect((await call(at)).text).toBe(res.text);
    expectGolden(
      "single-brief-const",
      (await call({ file: "src/math.ts", line: 5, symbol: "ZERO" })).text,
    );
    // A parameter is not in the outline: no kind, not the kind of its function.
    const param = await call({ file: "src/math.ts", line: 1, symbol: "a" });
    expect(param.text.split("\n")[0]).toBe("a — src/math.ts:1:21");
  }, 60_000);

  test("monorepo: callers in two packages, an interface, a doc line", async () => {
    const call = setup("monorepo");
    // Cold server: the app packages have no open file until the dependents step.
    expectGolden(
      "mono-brief-sumall",
      (await call({ file: "packages/core/src/stats.ts", line: 2, symbol: "sumAll" })).text,
    );
    expectGolden(
      "mono-brief-shape",
      (await call({ file: "packages/core/src/shape.ts", line: 1, symbol: "Shape" })).text,
    );
    expectGolden(
      "mono-brief-compute",
      (await call({ file: "packages/app-a/src/index.ts", line: 3, symbol: "computeTotal" })).text,
    );
  }, 60_000);

  test("no definition and a bad position are one line", async () => {
    const call = setup("single");
    const res = await call({ file: "src/index.ts", line: 99, symbol: "add" });
    expect(res.isError).toBe(true);
    expect(res.text.split("\n")).toHaveLength(1);
  }, 60_000);
});

describe("symbol_brief with the fake server", () => {
  let env: TestEnv;
  afterEach(() => env?.cleanup());

  async function run(scenario: Scenario) {
    env = makeEnv({ diagnosticsMs: 0, ...scenario }, { quietMs: 50 });
    env.file("a.fake", "one two\ntwo\nthree\nfour\n");
    env.file("fake.root", "");
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: [symbolBriefTool],
    });
    cleanups.push(() => core.dispose());
    return core.run("symbol_brief", { file: "a.fake", line: 1, symbol: "one" }, { root: env.root });
  }

  test("no call hierarchy: uses, and the source line when hover fails", async () => {
    const res = await run({});
    expect(res.text).toBe("one — a.fake:1:1\n  one two\n1 ref in 1 file · uses: a.fake:2");
  });

  test("call hierarchy: callers sorted, one per caller, top level named", async () => {
    const res = await run({
      callers: [
        { name: "z", line: 3 },
        { name: "z", line: 3 },
        { name: "y", line: 1 },
      ],
    });
    expect(res.text).toBe(
      "one — a.fake:1:1\n  one two\n1 ref in 1 file · callers: a.fake:2 y, a.fake:4 z",
    );
  });

  test("a module caller named by the file is top level, a namespace keeps its name", async () => {
    const res = await run({
      callers: [
        { name: "a.fake", line: 1, kind: 2 },
        { name: "<unknown>", line: 2, kind: 2 },
        { name: "Utils", line: 3, kind: 2 },
      ],
    });
    expect(res.text.split("\n").at(-1)).toBe(
      "1 ref in 1 file · callers: a.fake:2 (top level), a.fake:3 (top level), a.fake:4 Utils",
    );
  });
});
