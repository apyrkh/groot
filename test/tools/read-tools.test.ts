import { afterEach, describe, expect, test } from "bun:test";
import { utimesSync, writeFileSync } from "node:fs";
import { createToolCore, type ToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { readTools } from "../../src/tools";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

// ts-ls goldens and call patterns: the engine is pinned (tsgo has its own tests).
const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(name: "single" | "monorepo") {
  const fx = copyFixture(name);
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger, engine: "ts-ls" })],
    tools: readTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: fx.dir });
  return { fx, core, call };
}

async function golden(
  call: ReturnType<typeof setup>["call"],
  name: string,
  tool: string,
  args: Record<string, unknown>,
  isError = false,
) {
  const res = await call(tool, args);
  expect(Boolean(res.isError)).toBe(isError);
  expectGolden(name, res.text);
}

describe("read tools on the single-package fixture", () => {
  test("definition, hover, references, drift, not found", async () => {
    const { call } = setup("single");
    await golden(call, "single-definition", "lsp_definition", {
      file: "src/index.ts",
      line: 3,
      symbol: "add",
    });
    await golden(call, "single-hover", "lsp_hover", {
      file: "src/index.ts",
      line: 3,
      symbol: "add",
    });
    await golden(call, "single-references", "lsp_references", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
    });
    // The declaration stays out whether asked from it, a use site or an import line.
    const fromDecl = (await call("lsp_references", { file: "src/math.ts", line: 1, symbol: "add" }))
      .text;
    for (const line of [3, 1])
      expect(
        (await call("lsp_references", { file: "src/index.ts", line, symbol: "add" })).text,
      ).toBe(fromDecl);
    await golden(call, "single-references-decl", "lsp_references", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      includeDeclaration: true,
      snippets: false,
    });
    await golden(call, "single-definition-drift", "lsp_definition", {
      file: "src/index.ts",
      line: 1,
      symbol: "total",
    });
    await golden(call, "single-definition-column", "lsp_definition", {
      file: "src/index.ts",
      line: 3,
      column: 23,
    });
    await golden(
      call,
      "single-definition-notfound",
      "lsp_definition",
      { file: "src/index.ts", line: 3, symbol: "nope" },
      true,
    );
    await golden(call, "single-hover-nothing", "lsp_hover", {
      file: "src/index.ts",
      line: 2,
      column: 1,
    });
  }, 60_000);

  test("references on a symbol with no other use", async () => {
    const { call } = setup("single");
    await golden(call, "single-references-unused", "lsp_references", {
      file: "src/other.ts",
      line: 3,
      symbol: "next",
    });
  }, 60_000);

  test("several matches on a line", async () => {
    const { call } = setup("single");
    await golden(call, "single-hover-several", "lsp_hover", {
      file: "src/other.ts",
      line: 3,
      symbol: "add",
    });
    await golden(call, "single-hover-column", "lsp_hover", {
      file: "src/other.ts",
      line: 3,
      column: 21,
    });
  }, 60_000);

  test("auto snippets use the total count, not the page", async () => {
    const { fx, call } = setup("single");
    const uses = Array.from({ length: 12 }, (_, i) => `export const u${i} = add(${i}, 1);`);
    writeFileSync(`${fx.dir}/src/many.ts`, `import { add } from "./math";\n${uses.join("\n")}\n`);
    const args = { file: "src/math.ts", line: 1, symbol: "add", limit: 5, offset: 10 };
    const last = (await call("lsp_references", args)).text;
    expect(last).toContain("--snippets for source lines");
    expect(last).not.toContain("export const");
    const on = (await call("lsp_references", { ...args, snippets: true })).text;
    expect(on).toContain("export const");
    expect(on).not.toContain("--snippets");
  }, 60_000);

  test("an outside edit of the target file is seen by the next call", async () => {
    const { fx, call } = setup("single");
    const first = await call("lsp_definition", { file: "src/index.ts", line: 3, symbol: "add" });
    expect(first.text).toContain("src/math.ts:1:17");
    const p = `${fx.dir}/src/index.ts`;
    writeFileSync(p, `// one\n// two\n${await Bun.file(p).text()}`);
    utimesSync(p, Date.now() / 1000 + 5, Date.now() / 1000 + 5);
    await golden(call, "single-definition-after-edit", "lsp_definition", {
      file: "src/index.ts",
      line: 4,
      symbol: "add",
    });
  }, 60_000);
});

describe("outside edits to files groot never opened", () => {
  // tsserver watches such files itself but lags behind by up to ~100 ms; the stale-range
  // check opens the file and asks again, so the answer is right in the same call.
  test("definition target and references in other files", async () => {
    const { fx, call } = setup("single");
    const def = { file: "src/index.ts", line: 3, symbol: "add" };
    expect((await call("lsp_definition", def)).text).toContain("src/math.ts:1:17");
    const math = `${fx.dir}/src/math.ts`;
    writeFileSync(math, `// one\n// two\n${await Bun.file(math).text()}`);
    expect((await call("lsp_definition", def)).text).toBe(
      "add → src/math.ts:3:17 (lines 3-5)\n  export function add(a: number, b: number): number {",
    );

    const other = `${fx.dir}/src/other.ts`;
    writeFileSync(other, `// one\n${await Bun.file(other).text()}`);
    const refs = await call("lsp_references", { file: "src/math.ts", line: 3, symbol: "add" });
    expect(refs.text).toContain("src/other.ts\n  2:10  import { add, ZERO }");
    expect(refs.text).toContain("4:21  in next: export const next = add(ZERO, 5);");
  }, 60_000);
});

describe("read tools on the monorepo fixture", () => {
  test("definition and hover across packages", async () => {
    const { call } = setup("monorepo");
    await golden(call, "mono-definition", "lsp_definition", {
      file: "packages/app-a/src/index.ts",
      line: 3,
      symbol: "computeTotal",
    });
    await golden(call, "mono-hover", "lsp_hover", {
      file: "packages/app-a/src/index.ts",
      line: 3,
      symbol: "computeTotal",
    });
  }, 60_000);

  test("cross-package references are complete on a cold server", async () => {
    const { call } = setup("monorepo");
    const res = await call("lsp_references", {
      file: "packages/core/src/index.ts",
      line: 1,
      symbol: "computeTotal",
    });
    expectGolden("mono-references", res.text);
    for (const f of ["app-a/src/index.ts", "app-b/src/index.ts", "app-b/src/index.test.ts"]) {
      expect(res.text).toContain(`packages/${f}`);
    }
    const fromUse = await call("lsp_references", {
      file: "packages/app-a/src/index.ts",
      line: 3,
      symbol: "computeTotal",
    });
    expect(fromUse.text).toBe(res.text);
  }, 60_000);

  test("truncation with counts, then paging", async () => {
    const { call } = setup("monorepo");
    const args = { file: "packages/core/src/index.ts", line: 1, symbol: "computeTotal" };
    await golden(call, "mono-references-page1", "lsp_references", { ...args, limit: 2 });
    await golden(call, "mono-references-page2", "lsp_references", { ...args, limit: 2, offset: 2 });
    await golden(call, "mono-references-page4", "lsp_references", { ...args, limit: 2, offset: 6 });
  }, 60_000);
});

describe("lsp_definition kinds on the monorepo fixture", () => {
  test("type of a value, and an interface with implementations in two packages", async () => {
    const { call } = setup("monorepo");
    await golden(call, "mono-definition-type", "lsp_definition", {
      file: "packages/app-a/src/shape.ts",
      line: 9,
      symbol: "unit",
      kind: "type",
    });
    // Cold server: app-a and app-b have no open file until the dependents step.
    await golden(call, "mono-definition-impl", "lsp_definition", {
      file: "packages/core/src/shape.ts",
      line: 1,
      symbol: "Shape",
      kind: "implementation",
    });
    // A method of the interface gives the same two classes.
    await golden(call, "mono-definition-impl-method", "lsp_definition", {
      file: "packages/core/src/shape.ts",
      line: 2,
      symbol: "area",
      kind: "implementation",
    });
    await golden(call, "mono-definition-impl-offset", "lsp_definition", {
      file: "packages/core/src/shape.ts",
      line: 1,
      symbol: "Shape",
      kind: "implementation",
      offset: 1,
    });
    // The default kind is unchanged.
    const def = await call("lsp_definition", {
      file: "packages/app-a/src/shape.ts",
      line: 9,
      symbol: "Square",
    });
    expect(def.text).toBe(
      (
        await call("lsp_definition", {
          file: "packages/app-a/src/shape.ts",
          line: 9,
          symbol: "Square",
          kind: "definition",
        })
      ).text,
    );
  }, 60_000);

  test("single package: type", async () => {
    const { call } = setup("single");
    await golden(call, "single-definition-type", "lsp_definition", {
      file: "src/index.ts",
      line: 3,
      symbol: "add",
      kind: "type",
    });
  }, 60_000);
});

describe("lsp_definition kinds with the fake server", () => {
  async function run(scenario: Parameters<typeof makeEnv>[0], args: Record<string, unknown>) {
    const env: TestEnv = makeEnv(scenario, { capMs: 300 });
    cleanups.push(() => env.cleanup());
    const core: ToolCore = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: readTools,
    });
    cleanups.push(() => core.dispose());
    env.file("a.fake", "alpha\nbeta\n");
    return core.run(
      "lsp_definition",
      { file: "a.fake", line: 1, symbol: "alpha", ...args },
      {
        root: env.root,
      },
    );
  }

  test("a server without the capability gives a one-line error", async () => {
    expect(await run({}, { kind: "type" })).toEqual({
      text: "this language server has no type definition support; use groot hover",
      isError: true,
    });
    expect(await run({}, { kind: "implementation" })).toEqual({
      text: "this language server has no implementation support; use groot refs",
      isError: true,
    });
    // The default kind still works.
    expect((await run({}, {})).isError).toBeUndefined();
  }, 20_000);

  test("implementations are sorted and deduplicated; paging", async () => {
    const res = await run({ kinds: true }, { kind: "implementation" });
    expect(res.text.split("\n")[0]).toBe("alpha: 7 implementations");
    expect(res.text).toContain("alpha → a.fake:1:1");
    const page = await run({ kinds: true }, { kind: "type", offset: 5 });
    expect(page.text).not.toContain("implementations");
    expect(page.text).toContain("alpha → a.fake:5:1");
    expect(page.text).toContain("alpha → a.fake:4:1");
    expect(page.text).not.toContain("more");
    const first = await run({ kinds: true }, { kind: "type" });
    expect(first.text).toContain("+2 more → --offset 5");
  }, 20_000);

  test("a bad kind is rejected", async () => {
    const res = await run({ kinds: true }, { kind: "nope" });
    expect(res).toEqual({
      text: 'bad argument "kind": must be one of definition, type, implementation',
      isError: true,
    });
  }, 20_000);
});

describe("references with a failing definition request", () => {
  test("falls back to the unfiltered list", async () => {
    const env: TestEnv = makeEnv({ definitionError: true }, { capMs: 300 });
    cleanups.push(() => env.cleanup());
    const core: ToolCore = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: readTools,
    });
    cleanups.push(() => core.dispose());
    env.file("a.fake", "alpha\nbeta\n");
    const res = await core.run(
      "lsp_references",
      { file: "a.fake", line: 1, symbol: "alpha" },
      { root: env.root },
    );
    expect(res.isError).toBeUndefined();
    expect(res.text).toContain("alpha: 2 refs in 1 file");
  }, 20_000);
});

describe("warming note", () => {
  test("a server that never finishes progress gives the answer plus the note", async () => {
    const env: TestEnv = makeEnv(
      { progress: [{ beginMs: 10, endMs: null }] },
      { capMs: 400, quietMs: 50 },
    );
    cleanups.push(() => env.cleanup());
    const core: ToolCore = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: readTools,
    });
    cleanups.push(() => core.dispose());
    env.file("a.fake", "alpha\nbeta\n");
    const res = await core.run(
      "lsp_definition",
      { file: "a.fake", line: 1, symbol: "alpha" },
      { root: env.root },
    );
    expect(res.isError).toBeUndefined();
    expect(res.text).toMatch(
      /^alpha → a\.fake:1:1\n {2}alpha\n\(the language server was still loading after 0\.\d s; the answer may be incomplete; repeat the command\)$/,
    );

    // References do not wait a second and third time once the cap was hit.
    env.file("b.fake", "alpha again");
    const t0 = Date.now();
    const refs = await core.run(
      "lsp_references",
      { file: "b.fake", line: 1, symbol: "alpha" },
      { root: env.root },
    );
    expect(Date.now() - t0).toBeLessThan(800);
    expect(refs.text).toMatch(
      /\(the language server was still loading after 0\.\d s; the answer may be incomplete; repeat the command\)$/,
    );
  }, 20_000);
});
