import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LOAD } from "../../src/core/budget";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { commandCore } from "../command-core";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

/** More test files outside a config than one call opens: with the fixture's own, 5 stay out. */
const OVER_CAP = LOAD.dependentFiles + 2;
const LAST = OVER_CAP - 1;

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

/**
 * `sep-tests`: tsconfig.json leaves the tests out and does not reference tsconfig.test.json.
 * With `noTestConfig` no config owns them, so each one is seen only while it is open.
 */
function setup(opts: { ts7?: boolean; extraTests?: number; noTestConfig?: boolean } = {}) {
  const fx = copyFixture("sep-tests", opts.ts7 ? { ts7: true } : {});
  if (opts.noTestConfig) rmSync(join(fx.dir, "tsconfig.test.json"));
  for (let i = 0; i < (opts.extraTests ?? 0); i++) {
    const n = String(i).padStart(3, "0");
    writeFileSync(
      join(fx.dir, `test/sub/m${n}.test.ts`),
      `import { computeTotal } from "../../src/lib";\n\nexport const m${n} = computeTotal(${i}, 1);\n`,
    );
  }
  const core = commandCore(() =>
    createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger })],
      tools: allTools,
    }),
  );
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  const call = (tool: string, args: Record<string, unknown>) =>
    core.run(tool, args, { root: fx.dir });
  const read = (rel: string) => readFileSync(join(fx.dir, rel), "utf8");
  return { fx, call, read };
}

const at = { file: "src/lib.ts", line: 1, symbol: "computeTotal" };

describe("a test config that tsconfig.json does not reference", () => {
  test("references find every test file", async () => {
    const { call } = setup();
    const r = await call("refs", at);
    expect(r.isError).toBeUndefined();
    expectGolden("refs-septests", r.text);
  });

  test("references from a test file find the others", async () => {
    const { call } = setup();
    const r = await call("refs", { ...at, file: "test/a.test.ts" });
    expect(r.text).toContain("computeTotal: 8 refs in 4 files");
    expect(r.text).toContain("test/sub/b.test.ts");
  });

  test("TypeScript 7 (tsgo): references find every test file", async () => {
    const { call } = setup({ ts7: true });
    const r = await call("refs", at);
    expect(r.text).toContain("computeTotal: 8 refs in 4 files");
    expect(r.text).toContain("test/sub/b.test.ts");
  });

  test("rename dry run and rename cover every test file", async () => {
    const { call, read } = setup();
    const args = { ...at, newName: "sumUp" };
    const dry = await call("rename", { ...args, dryRun: true });
    expectGolden("rename-septests-dry", dry.text);
    const real = await call("rename", args);
    expect(real.isError).toBeUndefined();
    for (const f of ["test/a.test.ts", "test/sub/b.test.ts", "src/c.spec.ts"]) {
      expect(read(f)).not.toContain("computeTotal");
      expect(read(f)).toContain("sumUp");
    }
  });

  test("more tests than the cap: one open file loads them all, and a rename is written", async () => {
    const { call, read } = setup({ extraTests: LOAD.maxDocs + 10 });
    const files = LOAD.maxDocs + 10 + 4;
    const refs = await call("refs", { ...at, limit: 1 });
    expect(refs.text).toContain(`computeTotal: ${files * 2} refs in ${files} files`);
    expect(refs.text).not.toContain("not searched");
    const real = await call("rename", { ...at, newName: "sumUp" });
    expect(real.isError).toBeUndefined();
    expect(read(`test/sub/m${LAST}.test.ts`)).not.toContain("computeTotal");
  });

  test("past the dependents cap the rest is named as not searched", async () => {
    const { call } = setup({ extraTests: OVER_CAP, noTestConfig: true });
    const refs = await call("refs", { ...at, limit: 1 });
    expectGolden("refs-septests-unsearched", refs.text);
  }, 90_000);

  test("past the cap a dry run shows the note", async () => {
    const { call } = setup({ extraTests: OVER_CAP, noTestConfig: true });
    const dry = await call("rename", { ...at, newName: "sumUp", dryRun: true });
    expect(dry.isError).toBeUndefined();
    expect(dry.text).toContain(`not searched: test/sub/m${LAST}.test.ts — 2 mentions`);
  }, 90_000);

  test("past the cap a real rename refuses", async () => {
    const { call, read } = setup({ extraTests: OVER_CAP, noTestConfig: true });
    const args = { ...at, newName: "sumUp" };
    const before = read("src/lib.ts");
    const first = await call("rename", args);
    expect(first.isError).toBe(true);
    expectGolden("rename-septests-refused", first.text);
    expect(read("src/lib.ts")).toBe(before);
  }, 90_000);
});

describe("a file move past the dependents cap", () => {
  test("one real call loads every project and moves the file", async () => {
    const { call, read } = setup({ extraTests: OVER_CAP, noTestConfig: true });
    const r = await call("mv", { file: "src/lib.ts", newPath: "src/core/lib.ts" });
    expect(r.isError).toBeUndefined();
    expect(r.text).not.toContain("not started");
    expect(read(`test/sub/m${LAST}.test.ts`)).toContain("src/core/lib");
  }, 90_000);
});

describe("more isolated test files than can stay open", () => {
  test("a real rename refuses with no repeat advice; a dry run says to search as text", async () => {
    const { call, read } = setup({ extraTests: LOAD.maxDocs + 10, noTestConfig: true });
    const args = { ...at, newName: "sumUp" };
    const before = read("src/lib.ts");
    const real = await call("rename", args);
    expect(real.isError).toBe(true);
    expect(real.text).toContain("in more separate projects than can stay loaded at once");
    expect(real.text).toEndWith(
      "Use --dry-run for the edits known now and change the rest by hand",
    );
    expect(real.text).not.toMatch(/repeat/i);
    expect(read("src/lib.ts")).toBe(before);
    const refs = await call("refs", { ...at, limit: 1 });
    expect(refs.text).toContain("not searched: ");
    expect(refs.text).toContain("more not searched; search these files as text)");
    expect(refs.text).not.toMatch(/repeat/i);
  }, 90_000);
});

describe("a file in another git worktree", () => {
  // A worktree is a separate root with its own server. A call on the main root never
  // searches it, and says nothing about it: this documents that.
  test("is not searched from the main root, and not named either", async () => {
    const main = setup();
    const other = copyFixture("sep-tests");
    cleanups.push(() => other.cleanup());
    const r = await main.call("refs", at);
    expect(r.text).not.toContain(other.dir);
    expect(r.text).not.toContain("not searched");
    // Asked on the worktree's own root, it is a separate server with its own answer.
    const core = createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger })],
      tools: allTools,
    });
    cleanups.push(() => core.dispose());
    const wt = await core.run("refs", at, { root: other.dir });
    expect(wt.text).toContain("computeTotal: 8 refs in 4 files");
  }, 90_000);
});

/**
 * The monorepo fixture plus two root folders that no package owns, as in the bench layouts: an
 * `e2e/` folder with its own tsconfig.json, and a plain script under the root solution config
 * (`files: []`).
 */
function setupRootLayouts() {
  const fx = copyFixture("monorepo");
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(fx.dir, rel)), { recursive: true });
    writeFileSync(join(fx.dir, rel), text);
  };
  const use = (from: string, name: string) =>
    `import { computeTotal } from "${from}";\n\nexport const ${name} = computeTotal([7]);\n`;
  put(
    "e2e/tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        types: [],
        noEmit: true,
      },
      include: ["."],
    }),
  );
  put("e2e/total.e2e.ts", use("../packages/core/src/index", "fromE2e"));
  put("scripts/check.mjs", use("../packages/core/src/index.js", "fromScript"));
  // A second plain file in the same root folder group: one open per group would miss it.
  put("tools/report.ts", use("../packages/core/src/index", "fromTool"));
  const core = createToolCore({
    runtime,
    logger,
    providers: [createTsProvider({ logger })],
    tools: allTools,
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  return (tool: string, args: Record<string, unknown>) => core.run(tool, args, { root: fx.dir });
}

describe("root folders that no package config owns", () => {
  const core = { file: "packages/core/src/index.ts", line: 1, symbol: "computeTotal" };

  test("references list the e2e file and the plain scripts", async () => {
    const call = setupRootLayouts();
    const r = await call("refs", core);
    expect(r.text).toContain("e2e/total.e2e.ts");
    expect(r.text).toContain("scripts/check.mjs");
    expect(r.text).toContain("tools/report.ts");
    expect(r.text).not.toContain("not searched");
  }, 90_000);
});
