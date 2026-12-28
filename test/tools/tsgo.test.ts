// All TS tools on the TS 7 copies of the fixtures, served by tsgo (the default there).
// Output text may differ from ts-ls, so the goldens are `tsgo-*`.
import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider, type TsProviderOptions } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { commandCore } from "../command-core";
import { copyFixture } from "../fixture-helpers";
import { recordEngines } from "../started-engines";
import { expectGolden } from "./golden";
import { SHAPES } from "./outline-shapes";

const quiet: Runtime = { ...detectRuntime(), writeStderr: () => {} };

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(
  name: "single" | "monorepo",
  opts: Partial<Omit<TsProviderOptions, "logger">> = {},
  logs?: string[],
  onSend?: (bytes: Uint8Array) => void,
) {
  const fx = copyFixture(name, { ts7: true });
  const { runtime, started } = recordEngines({
    ...quiet,
    ...(logs ? { writeStderr: (t: string) => void logs.push(t) } : {}),
    spawn: (...a) => {
      const proc = quiet.spawn(...a);
      const write = proc.write.bind(proc);
      proc.write = (bytes) => {
        onSend?.(bytes);
        return write(bytes);
      };
      return proc;
    },
  });
  const logger = createLogger(runtime, logs ? "info" : "error");
  const core = commandCore(() =>
    createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger, ...opts })],
      tools: allTools,
      version: "0.2.0-test",
    }),
  );
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: fx.dir });
  const path = (rel: string) => join(fx.dir, rel);
  const read = (rel: string) => readFileSync(path(rel), "utf8");
  return { fx, call, path, read, started, renew: core.renew };
}

type Call = ReturnType<typeof setup>["call"];

async function golden(call: Call, name: string, tool: string, args: Record<string, unknown>) {
  const res = await call(tool, args);
  expect(res.isError).toBeUndefined();
  expectGolden(name, res.text);
  return res.text;
}

const diag = (call: Call, name: string, files: string[], extra = {}) =>
  golden(call, name, "lsp_diagnostics", { files, ...extra });

describe("tsgo: read tools", () => {
  test("single: definition, hover, references, drift after an outside edit", async () => {
    const { call, path } = setup("single");
    const add = { file: "src/index.ts", line: 3, symbol: "add" };
    await golden(call, "tsgo-single-definition", "lsp_definition", add);
    const hover = await golden(call, "tsgo-single-hover", "lsp_hover", add);
    expect(hover).toContain("add(a: number, b: number): number");
    const refs = await golden(call, "tsgo-single-references", "lsp_references", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
    });
    // Same set from the declaration, a use site and an import line, and the same as ts-ls.
    expect(refs).toContain("add: 4 refs in 2 files\n");
    for (const at of [add, { file: "src/index.ts", line: 1, symbol: "add" }])
      expect((await call("lsp_references", at)).text).toBe(refs);
    await golden(call, "tsgo-single-references-decl", "lsp_references", {
      file: "src/math.ts",
      line: 1,
      symbol: "add",
      includeDeclaration: true,
      snippets: false,
    });
    // An edit of an open file that is not the asked one: the stale check asks again.
    const math = path("src/math.ts");
    writeFileSync(math, `// one\n// two\n${readFileSync(math, "utf8")}`);
    expect((await call("lsp_definition", add)).text).toBe(
      "add → src/math.ts:3:17 (lines 3-5)\n  export function add(a: number, b: number): number {",
    );
  });

  test("monorepo: definition, hover, cross-package references on a cold server", async () => {
    const { call } = setup("monorepo");
    const use = { file: "packages/app-a/src/index.ts", line: 3, symbol: "computeTotal" };
    await golden(call, "tsgo-mono-definition", "lsp_definition", use);
    await golden(call, "tsgo-mono-hover", "lsp_hover", use);
    const refs = await golden(call, "tsgo-mono-references", "lsp_references", {
      file: "packages/core/src/index.ts",
      line: 1,
      symbol: "computeTotal",
    });
    for (const f of ["app-a/src/index.ts", "app-b/src/index.ts", "app-b/src/index.test.ts"]) {
      expect(refs).toContain(`packages/${f}`);
    }
    expect((await call("lsp_references", use)).text).toBe(refs);
  });
});

describe("tsgo: definition kinds", () => {
  test("monorepo: type and implementations in two packages match ts-ls", async () => {
    const { call } = setup("monorepo");
    await golden(call, "tsgo-mono-definition-type", "lsp_definition", {
      file: "packages/app-a/src/shape.ts",
      line: 9,
      symbol: "unit",
      kind: "type",
    });
    const impl = await golden(call, "tsgo-mono-definition-impl", "lsp_definition", {
      file: "packages/core/src/shape.ts",
      line: 1,
      symbol: "Shape",
      kind: "implementation",
    });
    expect(impl).toContain("packages/app-a/src/shape.ts");
    expect(impl).toContain("packages/app-b/src/shape.ts");
  });
});

describe("tsgo: symbol_brief", () => {
  test("single and monorepo: callers by call hierarchy, across packages", async () => {
    const single = setup("single").call;
    await golden(single, "tsgo-single-brief-add", "symbol_brief", {
      file: "src/index.ts",
      line: 3,
      symbol: "add",
    });
    const { call } = setup("monorepo");
    const brief = await golden(call, "tsgo-mono-brief-sumall", "symbol_brief", {
      file: "packages/core/src/stats.ts",
      line: 2,
      symbol: "sumAll",
    });
    expect(brief).toContain("callers: packages/app-a/src/stats.ts:");
    await golden(call, "tsgo-mono-brief-shape", "symbol_brief", {
      file: "packages/core/src/shape.ts",
      line: 1,
      symbol: "Shape",
    });
  });
});

describe("tsgo: outline", () => {
  test("labels match ts-ls, and import bindings are left out (also split over lines)", async () => {
    const { call, path } = setup("single");
    writeFileSync(path("src/shapes.ts"), SHAPES);
    const shapes = await golden(call, "tsgo-single-outline-shapes", "outline", {
      file: "src/shapes.ts",
    });
    const tsLs = readFileSync(join(import.meta.dir, "golden/single-outline-shapes.txt"), "utf8");
    // The kinds differ (type alias, enum member, accessor); the TS provider evens them out.
    expect(`${shapes}\n`).toBe(tsLs);
    expect(shapes).not.toContain("add");
    expect(shapes).not.toContain("plus");
  });
});

describe("tsgo: diagnostics", () => {
  test("clean, errors, all severities, several files", async () => {
    const { call, path } = setup("single");
    await diag(call, "tsgo-diag-single-clean", ["src/math.ts"]);
    writeFileSync(
      path("src/bad.ts"),
      `export const n: number = "x";\nexport function f() {\n  const unused = 1;\n  return missing;\n}\n`,
    );
    await diag(call, "tsgo-diag-single-errors", ["src/bad.ts"]);
    await diag(call, "tsgo-diag-single-all", ["src/bad.ts"], { severity: "all" });
    await diag(call, "tsgo-diag-single-several", ["src/math.ts", "src/bad.ts", "src/other.ts"]);
  });

  test("edit on disk, then fix, in the same call", async () => {
    const { call, path } = setup("single");
    const file = path("src/index.ts");
    const original = readFileSync(file, "utf8");
    expect((await call("lsp_diagnostics", { files: ["src/index.ts"] })).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    appendFileSync(file, "export const bad: string = 1;\n");
    await diag(call, "tsgo-diag-single-after-edit", ["src/index.ts"]);
    writeFileSync(file, original);
    expect((await call("lsp_diagnostics", { files: ["src/index.ts"] })).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  });

  test("a dependency groot never opened, edited just before the command", async () => {
    const { call, path, renew } = setup("single");
    const files = { files: ["src/index.ts"] };
    expect((await call("lsp_diagnostics", files)).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    const math = path("src/math.ts");
    const original = readFileSync(math, "utf8");
    for (let i = 0; i < 3; i++) {
      writeFileSync(math, original.replace("a: number, b", "a: string, b"));
      await renew();
      const res = await call("lsp_diagnostics", files);
      expect(res.text).toContain("src/index.ts — 1 error");
      expect(res.text).toContain("TS2345");
      writeFileSync(math, original);
      await renew();
      expect((await call("lsp_diagnostics", files)).text).toBe(
        "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
      );
    }
  });

  test("a root over 5,000 files: one check of the file, as in a small root", async () => {
    const checks = async (files: number) => {
      let sent = "";
      const { call, path } = setup("single", {}, undefined, (bytes) => {
        sent += new TextDecoder().decode(bytes);
      });
      mkdirSync(path("src/many"));
      for (let i = 0; i < files; i++)
        writeFileSync(path(`src/many/f${i}.ts`), `export const v = ${i};\n`);
      const res = await call("lsp_diagnostics", { files: ["src/index.ts"] });
      expect(res.text).toStartWith("clean: src/index.ts\n");
      expect(sent).not.toContain("workspace/didChangeWatchedFiles");
      return sent.split('"textDocument/diagnostic"').length - 1;
    };
    // The start check of the config, the readiness pull after the open, and the check.
    expect(await checks(1)).toBe(3);
    expect(await checks(5001)).toBe(3);
  });

  test("monorepo: an error across packages", async () => {
    const { call, path } = setup("monorepo");
    writeFileSync(
      path("packages/app-a/src/index.ts"),
      `import { computeTotal } from "../../core/src/index";\n\nexport const totalA = computeTotal("x");\n`,
    );
    await diag(call, "tsgo-diag-mono-errors", [
      "packages/app-a/src/index.ts",
      "packages/app-b/src/index.ts",
    ]);
  });
});

describe("tsgo: rename", () => {
  test("single: dry run, then applied; shorthand stays valid", async () => {
    const { call, read } = setup("single");
    const args = { file: "src/math.ts", line: 1, symbol: "add", newName: "plus" };
    await golden(call, "tsgo-rename-single-dry", "lsp_rename", { ...args, dryRun: true });
    expect(read("src/math.ts")).toContain("function add(");
    await golden(call, "tsgo-rename-single-applied", "lsp_rename", args);
    expect(read("src/index.ts")).toBe(
      'import { plus } from "./math";\n\nexport const total = plus(1, 2);\n',
    );
    expect(read("src/other.ts")).toContain("import { plus, ZERO }");
    expect((await call("lsp_diagnostics", { files: ["src/index.ts", "src/other.ts"] })).text).toBe(
      "clean: src/index.ts, src/other.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  });

  test("shorthand property: the rename keeps the object key", async () => {
    const { call, path, read } = setup("single");
    writeFileSync(
      path("src/obj.ts"),
      "export function make() {\n  const label = 1;\n  return { label };\n}\nexport const v = make().label;\n",
    );
    const r = await call("lsp_rename", {
      file: "src/obj.ts",
      line: 2,
      symbol: "label",
      newName: "title",
    });
    expect(r.isError).toBeUndefined();
    expect(read("src/obj.ts")).toContain("return { label: title };");
    expect((await call("lsp_diagnostics", { files: ["src/obj.ts"] })).text).toBe(
      "clean: src/obj.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  });

  test("monorepo: every package and the spec project", async () => {
    const { call, read } = setup("monorepo");
    const args = {
      file: "packages/core/src/index.ts",
      line: 1,
      symbol: "computeTotal",
      newName: "sumAll",
    };
    await golden(call, "tsgo-rename-mono-dry", "lsp_rename", { ...args, dryRun: true });
    await golden(call, "tsgo-rename-mono-applied", "lsp_rename", args);
    for (const [p, n] of [
      ["packages/core/src/index.ts", 1],
      ["packages/app-a/src/index.ts", 2],
      ["packages/app-b/src/index.ts", 2],
      ["packages/app-b/src/index.test.ts", 2],
    ] as const) {
      expect(read(p).match(/sumAll/g)?.length).toBe(n);
    }
  });
});

describe("tsgo: the engine and its fallback", () => {
  test("tsgo serves a TS 7 workspace, with the workspace TypeScript", async () => {
    const logs: string[] = [];
    const { call, started } = setup("single", {}, logs);
    expect(
      (await call("lsp_definition", { file: "src/index.ts", line: 3, symbol: "add" })).isError,
    ).toBeUndefined();
    expect(started).toEqual(["tsgo"]);
    expect(logs.join("")).toMatch(/typescript 7\.\d+\.\d+ \(workspace\) for tsgo/);
  });

  test("a broken tsgo binary: ts-ls answers, exactly one warning line", async () => {
    const logs: string[] = [];
    const scratch = copyFixture("single");
    cleanups.push(() => scratch.cleanup());
    const broken = join(scratch.dir, "broken-tsc");
    writeFileSync(broken, "#!/bin/sh\necho 'tsc: cannot start' >&2\nexit 1\n", { mode: 0o755 });
    const { call, started } = setup("single", { engine: "tsgo", serverPath: broken }, logs);
    const def = await call("lsp_definition", { file: "src/index.ts", line: 3, symbol: "add" });
    expect(def.isError).toBeUndefined();
    expect(def.text).toContain("add → src/math.ts:1:17");
    const loud = logs.filter((l) => l.includes("] warn:") || l.includes("] error:"));
    expect(loud).toHaveLength(1);
    expect(loud[0]).toContain("tsgo could not start");
    expect(loud[0]).toContain("using typescript-language-server");
    expect(started).toEqual(["tsgo", "ts-ls"]);
    expect(logs.join("")).toMatch(/typescript 6\.\d+\.\d+ \(bundled\)/);
  });
});

describe("lsp_move_file (tsgo)", () => {
  test("a move to a new folder updates both importers", async () => {
    const { call, read } = setup("single");
    const r = await call("lsp_move_file", { file: "src/math.ts", newPath: "src/lib/math.ts" });
    expect(r.isError).toBeUndefined();
    expectGolden("tsgo-move-single", r.text);
    expect(read("src/index.ts")).toContain('from "./lib/math"');
    expect(read("src/other.ts")).toContain('from "./lib/math"');
    const d = await call("lsp_diagnostics", { files: ["src/index.ts", "src/other.ts"] });
    expect(d.text).toBe(
      "clean: src/index.ts, src/other.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  });

  // tsgo answers a move with path rewrites of unresolved relative imports in any file, the
  // move's own edits aside. Here: one in a dependency's types (a real package does this to
  // find optional types) and one in a project file. Both name the same path before and after.
  const depTypes = "node_modules/dep/internal/types.d.mts";
  const depImport = 'import("../../../node_modules/undici-types/index.d.ts.mjs")';
  // With a BOM: server positions do not count it.
  const broken = '\uFEFFimport type { X } from "../src/missing.js";\n\nexport type Y = X;\n';
  function addUnrelatedImports(path: (rel: string) => string) {
    const write = (rel: string, text: string) => {
      mkdirSync(dirname(path(rel)), { recursive: true });
      writeFileSync(path(rel), text);
    };
    write("node_modules/dep/package.json", '{ "name": "dep", "types": "./index.d.mts" }\n');
    write("node_modules/dep/index.d.mts", 'export type { Init } from "./internal/types.mjs";\n');
    write(depTypes, `export type Init = ${depImport}.RequestInit;\n`);
    write("node_modules/undici-types/package.json", '{ "name": "undici-types" }\n');
    write("node_modules/undici-types/index.d.ts", "export interface RequestInit {}\n");
    write("src/client.ts", 'import type { Init } from "dep";\n\nexport const init: Init = {};\n');
    write("src/broken.ts", broken);
  }

  test("path rewrites that do not name the moved file are not applied; a note says so", async () => {
    const { call, path, read } = setup("single");
    addUnrelatedImports(path);
    const move = { file: "src/math.ts", newPath: "src/lib/math.ts" };
    const dry = await call("lsp_move_file", { ...move, dryRun: true });
    expect(dry.isError).toBeUndefined();
    expectGolden("tsgo-move-unrelated-dry", dry.text);
    expect(existsSync(path("src/lib"))).toBe(false);

    const r = await call("lsp_move_file", move);
    expect(r.isError).toBeUndefined();
    expectGolden("tsgo-move-unrelated", r.text);
    expect(read("src/index.ts")).toContain('from "./lib/math"');
    expect(read(depTypes)).toContain(depImport);
    expect(read("src/broken.ts")).toBe(broken);
  });

  test("ts-ls on the same files: no such edits, no note (as before)", async () => {
    const { call, path, read } = setup("single", { engine: "ts-ls" });
    addUnrelatedImports(path);
    const r = await call("lsp_move_file", { file: "src/math.ts", newPath: "src/lib/math.ts" });
    expect(r.isError).toBeUndefined();
    expect(r.text).toBe(
      "Moved src/math.ts → src/lib/math.ts: 2 edits in 2 files (applied)\nsrc/index.ts: 1:22\nsrc/other.ts: 1:28",
    );
    expect(read(depTypes)).toContain(depImport);
    expect(read("src/broken.ts")).toBe(broken);
  });

  test("a folder-only import of the moved index file is updated, not dropped", async () => {
    const { call, path, read } = setup("single");
    mkdirSync(path("src/x"));
    writeFileSync(path("src/x/index.ts"), "export const x = 1;\n");
    writeFileSync(path("src/slash.ts"), 'import { x } from "./x/";\n\nexport const s = x;\n');
    const r = await call("lsp_move_file", { file: "src/x/index.ts", newPath: "src/x.ts" });
    expect(r.isError).toBeUndefined();
    expect(r.text).not.toContain("not applied");
    expect(read("src/slash.ts")).not.toContain('"./x/"');
    const d = await call("lsp_diagnostics", { files: ["src/slash.ts"] });
    expect(d.text).toBe(
      "clean: src/slash.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  });

  test("a dependency that imports the moved file still refuses the move", async () => {
    const { call, path, read } = setup("single");
    addUnrelatedImports(path);
    const uses = 'export type Add = typeof import("../../../src/math").add;\n';
    writeFileSync(path(depTypes), uses);
    const r = await call("lsp_move_file", { file: "src/math.ts", newPath: "src/lib/math.ts" });
    expect(r.isError).toBe(true);
    expect(r.text).toBe(
      `move refused: the file is used in ${depTypes} (under node_modules); groot does not edit that`,
    );
    expect(read(depTypes)).toBe(uses);
    expect(existsSync(path("src/math.ts"))).toBe(true);
  });
});
