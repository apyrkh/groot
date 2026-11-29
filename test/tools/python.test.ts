import { afterEach, describe, expect, test } from "bun:test";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createPyProvider } from "../../src/providers/py";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture, repoPyServer } from "../fixture-helpers";
import { expectGolden } from "./golden";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup() {
  const fx = copyFixture("python");
  const core = createToolCore({
    runtime,
    logger,
    providers: [createPyProvider({ logger, serverPath: repoPyServer })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  return async (name: string, tool: string, args: Record<string, unknown>, isError = false) => {
    const res = await core.run(tool, args, { root: fx.dir });
    expect(Boolean(res.isError)).toBe(isError);
    expectGolden(`py-${name}`, res.text);
    return res.text;
  };
}

describe("Python fixture (basedpyright)", () => {
  test("definition, hover, references", async () => {
    const golden = setup();
    await golden("definition", "lsp_definition", {
      file: "shop/cart.py",
      line: 6,
      symbol: "apply_discount",
    });
    await golden("hover", "lsp_hover", { file: "shop/cart.py", line: 6, symbol: "apply_discount" });
    await golden("references", "lsp_references", {
      file: "shop/pricing.py",
      line: 4,
      symbol: "apply_discount",
    });
    await golden("references-cross", "lsp_references", {
      file: "shop/cart.py",
      line: 5,
      symbol: "total",
    });
  }, 90_000);

  test("definition kinds", async () => {
    const golden = setup();
    await golden("definition-type", "lsp_definition", {
      file: "shop/cart.py",
      line: 10,
      symbol: "s",
      kind: "type",
    });
    await golden("definition-impl", "lsp_definition", {
      file: "shop/shapes.py",
      line: 4,
      symbol: "area",
      kind: "implementation",
    });
    await golden("definition-impl-class", "lsp_definition", {
      file: "shop/shapes.py",
      line: 1,
      symbol: "Shape",
      kind: "implementation",
    });
  }, 90_000);

  test("outline, workspace symbol, symbol brief", async () => {
    const golden = setup();
    await golden("outline-shapes", "outline", { file: "shop/shapes.py" });
    await golden("outline-cart", "outline", { file: "shop/cart.py" });
    await golden("outline-pricing", "outline", { file: "shop/pricing.py" });
    await golden("workspace-symbol", "lsp_workspace_symbol", { query: "Circle" });
    await golden("workspace-symbol-fn", "lsp_workspace_symbol", { query: "apply_disc" });
    await golden("brief", "symbol_brief", {
      file: "shop/pricing.py",
      line: 4,
      symbol: "apply_discount",
    });
    await golden("brief-class", "symbol_brief", {
      file: "shop/shapes.py",
      line: 1,
      symbol: "Shape",
    });
  }, 90_000);

  test("diagnostics", async () => {
    const golden = setup();
    await golden("diag-errors", "lsp_diagnostics", { files: ["shop/broken.py"] });
    await golden("diag-clean", "lsp_diagnostics", { files: ["shop/cart.py", "app.py"] });
  }, 90_000);

  test("rename across files, dry run then applied", async () => {
    const golden = setup();
    await golden("rename-dry", "lsp_rename", {
      file: "shop/pricing.py",
      line: 4,
      symbol: "apply_discount",
      newName: "discounted",
      dryRun: true,
    });
    await golden("rename", "lsp_rename", {
      file: "shop/pricing.py",
      line: 4,
      symbol: "apply_discount",
      newName: "discounted",
    });
    await golden("rename-refs-after", "lsp_references", {
      file: "shop/pricing.py",
      line: 4,
      symbol: "discounted",
    });
    await golden(
      "rename-bad-name",
      "lsp_rename",
      { file: "shop/cart.py", line: 5, symbol: "total", newName: "class" },
      true,
    );
  }, 90_000);

  test("groot_status shows the Python server", async () => {
    const fx = copyFixture("python");
    const core = createToolCore({
      runtime,
      logger,
      providers: [createPyProvider({ logger, serverPath: repoPyServer })],
      tools: allTools,
      version: "0.2.0-test",
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    await core.run("lsp_hover", { file: "app.py", line: 4, symbol: "total" }, { root: fx.dir });
    const res = await core.run("groot_status", {}, { root: fx.dir });
    const line = res.text.split("\n")[1] ?? "";
    expect(line.startsWith(`py  ${await runtime.realpath(fx.dir)}  `)).toBe(true);
    expect(line.slice(line.indexOf("basedpyright"))).toMatch(
      /^basedpyright · \d+\.\d+\.\d+ \(override\) · ready · \d+(\.\d)? (MB|GB) · 1 open · idle \d+s$/,
    );
  }, 60_000);

  test("no server installed: the error says how to install one", async () => {
    const fx = copyFixture("python");
    const bare = { ...runtime, which: async () => undefined };
    const core = createToolCore({
      runtime: bare,
      logger,
      providers: [createPyProvider({ logger })],
      tools: allTools,
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    const res = await core.run(
      "lsp_hover",
      { file: "app.py", line: 4, symbol: "total" },
      { root: fx.dir },
    );
    expect(res.isError).toBe(true);
    expect(res.text).toBe(
      `no Python language server found (checked ${await runtime.realpath(fx.dir)}/.venv/bin, ${await runtime.realpath(fx.dir)}/venv/bin, node_modules/.bin, PATH). Install it: pip install basedpyright (or npm i -D basedpyright)`,
    );
  }, 30_000);
});
