import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

  test("rename lists an untyped call it cannot link", async () => {
    const fx = copyFixture("python");
    const core = createToolCore({
      runtime,
      logger,
      providers: [createPyProvider({ logger, serverPath: repoPyServer })],
      tools: allTools,
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    const legacy = "def run(pricing):\n    return pricing.apply_discount(10.0, 0.1)\n";
    writeFileSync(join(fx.dir, "shop/legacy.py"), legacy);
    const res = await core.run(
      "lsp_rename",
      { file: "shop/pricing.py", line: 4, symbol: "apply_discount", newName: "discounted" },
      { root: fx.dir },
    );
    expect(res.isError).toBeUndefined();
    expectGolden("py-rename-leftovers", res.text);
    expect(readFileSync(join(fx.dir, "shop/legacy.py"), "utf8")).toBe(legacy);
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

/**
 * `py-layout`: a `src/` layout whose pyright config includes `src` and `tests/typing` only and
 * excludes `legacy`, like click, plus a script under a dot folder.
 */
function setupLayout() {
  const fx = copyFixture("py-layout");
  const core = createToolCore({
    runtime,
    logger,
    providers: [createPyProvider({ logger, serverPath: repoPyServer })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: fx.dir });
  const read = (rel: string) => readFileSync(join(fx.dir, rel), "utf8");
  return { call, read };
}

const widget = { file: "src/pkg/core.py", line: 1, symbol: "Widget" };

describe("Python src layout with a narrow config include", () => {
  test("references: tests/typing resolves `import pkg` (search paths on)", async () => {
    const { call } = setupLayout();
    const r = await call("lsp_references", widget);
    expect(r.text).toContain("tests/typing/t_typing.py");
  }, 90_000);

  test("references: files the server does not load are opened and listed", async () => {
    const { call } = setupLayout();
    const r = await call("lsp_references", widget);
    // Outside include, matched by exclude, under a dot folder.
    expect(r.text).toContain("tests/test_use.py");
    expect(r.text).toContain("legacy/old.py");
    expect(r.text).toContain(".ci/check.py");
    expect(r.text).not.toContain("not searched");
  }, 90_000);

  test("goldens: references, rename dry run, then an applied rename edits every file", async () => {
    const { call, read } = setupLayout();
    const refs = await call("lsp_references", widget);
    expectGolden("py-layout-references", refs.text);
    const args = { ...widget, newName: "Gadget" };
    const dry = await call("lsp_rename", { ...args, dryRun: true });
    expectGolden("py-layout-rename-dry", dry.text);
    const real = await call("lsp_rename", args);
    expect(real.isError).toBeUndefined();
    expectGolden("py-layout-rename", real.text);
    for (const f of [
      "tests/test_use.py",
      "tests/typing/t_typing.py",
      "legacy/old.py",
      ".ci/check.py",
    ]) {
      expect(read(f)).not.toContain("Widget");
      expect(read(f)).toContain("Gadget");
    }
  }, 90_000);
});

describe("lsp_move_file (basedpyright)", () => {
  test("a rename in the same folder updates the imports", async () => {
    const golden = setup();
    await golden("move-same-folder", "lsp_move_file", {
      file: "shop/pricing.py",
      newPath: "shop/prices.py",
    });
  }, 60_000);

  test("a move to another folder is refused", async () => {
    const golden = setup();
    await golden(
      "move-other-folder",
      "lsp_move_file",
      { file: "shop/pricing.py", newPath: "lib/pricing.py" },
      true,
    );
  }, 60_000);
});
