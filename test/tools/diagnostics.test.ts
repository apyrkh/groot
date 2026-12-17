import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(name: "single" | "monorepo", maxDocs?: number) {
  const fx = copyFixture(name);
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger })],
    tools: allTools,
    ...(maxDocs !== undefined ? { maxDocs } : {}),
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (args: Record<string, unknown>) =>
    core.run("lsp_diagnostics", args, { root: fx.dir });
  const path = (rel: string) => `${fx.dir}/${rel}`;
  return { fx, call, path };
}

type Call = ReturnType<typeof setup>["call"];

async function golden(call: Call, name: string, args: Record<string, unknown>, isError = false) {
  const res = await call(args);
  expect(Boolean(res.isError)).toBe(isError);
  expectGolden(name, res.text);
}

describe("diagnostics on the single-package fixture", () => {
  test("clean, errors, hints, several files, not found", async () => {
    const { call, path } = setup("single");
    await golden(call, "diag-single-clean", { files: ["src/math.ts"] });
    writeFileSync(
      path("src/bad.ts"),
      `export const n: number = "x";\nexport function f() {\n  const unused = 1;\n  return missing;\n}\n`,
    );
    await golden(call, "diag-single-errors", { files: ["src/bad.ts"] });
    await golden(call, "diag-single-all", { files: ["src/bad.ts"], severity: "all" });
    await golden(call, "diag-single-error-only", { files: ["src/bad.ts"], severity: "error" });
    await golden(call, "diag-single-several", {
      files: ["src/math.ts", "src/bad.ts", "src/nope.ts", "./src/math.ts", "src/other.ts"],
    });
    await golden(call, "diag-single-notfound", { files: ["src/nope.ts"] }, true);
    writeFileSync(path("README.md"), "# readme\n");
    await golden(call, "diag-single-noprovider", { files: ["README.md"] }, true);
    // A missing file is not found whatever its extension; an existing non-source file is not.
    await golden(call, "diag-single-notfound-txt", { files: ["nope.txt"] }, true);
    const mixed = await call({ files: ["src/bad.ts", "src/nope.ts"] });
    expect(mixed.data).toMatchObject({ errors: 2, failures: ["src/nope.ts — file not found"] });
  }, 60_000);

  test("truncation with counts", async () => {
    const { call, path } = setup("single");
    const lines = Array.from({ length: 60 }, (_, i) => `export const e${i}: number = "x";`);
    writeFileSync(path("src/many.ts"), `${lines.join("\n")}\n`);
    await golden(call, "diag-single-truncated", { files: ["src/many.ts"] });
  }, 60_000);

  test("edit on disk gives fresh diagnostics in the same call, then fix clears them", async () => {
    const { call, path } = setup("single");
    const file = path("src/index.ts");
    const original = readFileSync(file, "utf8");
    await golden(call, "diag-single-before-edit", { files: ["src/index.ts"] });
    appendFileSync(file, `export const bad: string = 1;\n`);
    await golden(call, "diag-single-after-edit", { files: ["src/index.ts"] });
    writeFileSync(file, original);
    await golden(call, "diag-single-after-fix", { files: ["src/index.ts"] });
  }, 60_000);

  test("a burst of edit and call never returns an older result", async () => {
    const { call, path } = setup("single");
    const file = path("src/index.ts");
    const original = readFileSync(file, "utf8");
    for (let i = 0; i < 8; i++) {
      writeFileSync(file, `${original}export const b${i}: string = ${i};\n`);
      const res = await call({ files: ["src/index.ts"] });
      expect(res.text).toContain(`src/index.ts — 1 error\nE 4:14  TS2322`);
      writeFileSync(file, original);
      expect((await call({ files: ["src/index.ts"] })).text).toBe(
        "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
      );
    }
  }, 60_000);

  test("many clean files collapse into a count", async () => {
    const { call, path } = setup("single");
    const extra = Array.from({ length: 6 }, (_, i) => `src/extra${i}.ts`);
    for (const [i, f] of extra.entries()) writeFileSync(path(f), `export const e${i} = ${i};\n`);
    await golden(call, "diag-single-clean-many", {
      files: ["src/index.ts", "src/math.ts", ...extra],
    });
  }, 60_000);

  test("no upper limit of files; none is an input error", async () => {
    const { call, path } = setup("single");
    const files = Array.from({ length: 21 }, (_, i) => `src/n${i}.ts`);
    for (const [i, f] of files.entries()) writeFileSync(path(f), `export const n${i} = ${i};\n`);
    const res = await call({ files });
    expect(res.isError).toBeUndefined();
    expect(res.text).toBe(
      "clean: 21 files\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    const none = await call({ files: [] });
    expect(none.isError).toBe(true);
  }, 120_000);

  test("more files than the open-file limit: each is checked for its disk content", async () => {
    const { call, path } = setup("single", 5);
    const files = Array.from({ length: 12 }, (_, i) => `src/b${i}.ts`);
    for (const [i, f] of files.entries())
      writeFileSync(path(f), `export const b${i}: number = "${i}";\n`);
    const res = await call({ files });
    expect(res.data).toMatchObject({ errors: 12, failures: [] });
    for (const f of files)
      expect(res.text).toContain(
        `${f} — 1 error\nE 1:14  TS2322 Type 'string' is not assignable to type 'number'.`,
      );
    expect(res.text.split("\n")).toHaveLength(25);
    // Fixed on disk: the next call answers for the new content of every file.
    for (const [i, f] of files.entries()) writeFileSync(path(f), `export const b${i} = ${i};\n`);
    expect((await call({ files })).text).toBe(
      "clean: 12 files\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  }, 120_000);

  test("an edit of a dependency changes the result of an unchanged open file", async () => {
    const { call, path } = setup("single");
    expect((await call({ files: ["src/index.ts", "src/math.ts"] })).text).toBe(
      "clean: src/index.ts, src/math.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    const math = path("src/math.ts");
    writeFileSync(math, readFileSync(math, "utf8").replace("a: number, b", "a: string, b"));
    const res = await call({ files: ["src/index.ts"] });
    expect(res.text).toContain("src/index.ts — 1 error");
    expect(res.text).toContain("TS2345");
    writeFileSync(math, readFileSync(math, "utf8").replace("a: string, b", "a: number, b"));
    expect((await call({ files: ["src/index.ts"] })).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  }, 60_000);

  test("an edit of a dependency groot never opened, then an immediate call", async () => {
    const { call, path } = setup("single");
    expect((await call({ files: ["src/index.ts"] })).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    const math = path("src/math.ts");
    const original = readFileSync(math, "utf8");
    writeFileSync(math, original.replace("a: number, b", "a: string, b"));
    const res = await call({ files: ["src/index.ts"] });
    expect(res.text).toContain("src/index.ts — 1 error");
    expect(res.text).toContain("TS2345");
    writeFileSync(math, original);
    expect((await call({ files: ["src/index.ts"] })).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
  }, 60_000);

  test("a file never opened by groot but edited on disk", async () => {
    const { call, path } = setup("single");
    expect((await call({ files: ["src/index.ts"] })).text).toBe(
      "clean: src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    writeFileSync(path("src/other.ts"), `export const x: number = "s";\n`);
    const res = await call({ files: ["src/other.ts"] });
    expect(res.text).toContain("src/other.ts — 1 error");
  }, 60_000);
});

describe("diagnostics on the monorepo fixture", () => {
  test("clean, errors, several files", async () => {
    const { call, path } = setup("monorepo");
    await golden(call, "diag-mono-clean", { files: ["packages/core/src/index.ts"] });
    writeFileSync(
      path("packages/app-a/src/index.ts"),
      `import { computeTotal } from "../../core/src/index";\n\nexport const totalA = computeTotal("x");\n`,
    );
    await golden(call, "diag-mono-errors", {
      files: ["packages/app-a/src/index.ts", "packages/app-b/src/index.ts"],
    });
  }, 60_000);

  test("edit on disk then fix, across packages", async () => {
    const { call, path } = setup("monorepo");
    const core = path("packages/core/src/index.ts");
    const original = readFileSync(core, "utf8");
    expect((await call({ files: ["packages/app-a/src/index.ts"] })).text).toBe(
      "clean: packages/app-a/src/index.ts\n(files that import these were not checked: after a change of an export, run the project's type check)",
    );
    writeFileSync(core, original.replace("computeTotal(", "computeTotal2("));
    const broken = await call({ files: ["packages/app-a/src/index.ts"] });
    expect(broken.text).toContain("packages/app-a/src/index.ts — 1 error");
    writeFileSync(core, original);
    await golden(call, "diag-mono-after-fix", { files: ["packages/app-a/src/index.ts"] });
  }, 60_000);
});
