// `body: true` and enclosing names on the real engines. The source files are added to a copy
// of the fixture, so the other fixture goldens do not change.
import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import type { LanguageProvider } from "../../src/providers/types";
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

const TS_BODY = `import { add } from "./math";

export const twice = (n: number): number => {
  const x = add(n, n);
  return x;
};

export class Counter {
  count = 0;
  bump(): number {
    this.count = add(this.count, 1);
    return this.count;
  }
}

export function pick(x: string): string;
export function pick(x: number): number;
export function pick(x: string | number): string | number {
  return x;
}

export const all = twice(2) + new Counter().bump() + Number(pick(1));
`;

const TS_NAMES = `import { add } from "./math";

export function sum3(a: number): number {
  return add(add(a, 1), 2);
}

export class A {
  run(): number {
    return add(1, 2);
  }
}

export class B {
  run(): number {
    return add(3, 4);
  }
}
`;

function setup(
  name: "single" | "monorepo",
  provider: LanguageProvider,
  files: Record<string, string>,
  ts7 = false,
  body = true,
) {
  const fx = copyFixture(name, { ts7 });
  for (const [rel, text] of Object.entries(files)) writeFileSync(join(fx.dir, rel), text);
  const core = createToolCore({ runtime, logger, providers: [provider], tools: allTools });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => core.dispose());
  return async (tool: string, args: Record<string, unknown>) => {
    const res = await core.run(tool, body ? { ...args, body: true } : args, { root: fx.dir });
    expect(res.isError).toBeUndefined();
    return res.text;
  };
}

const LAST = 22;
const tsCalls = [
  { file: "src/body.ts", line: LAST, symbol: "twice" },
  { file: "src/body.ts", line: LAST, symbol: "Counter" },
  { file: "src/body.ts", line: LAST, symbol: "bump" },
  { file: "src/body.ts", line: LAST, symbol: "pick" },
  { file: "src/index.ts", line: 3, symbol: "add" },
];

async function tsBodies(ts7: boolean) {
  const call = setup("single", createTsProvider({ logger }), { "src/body.ts": TS_BODY }, ts7);
  const out: string[] = [];
  for (const args of tsCalls) out.push(await call("lsp_definition", args));
  out.push(await call("symbol_brief", { file: "src/index.ts", line: 3, symbol: "add" }));
  // Overloads: the header names the implementation, whose lines the body shows.
  out.push(await call("symbol_brief", { file: "src/body.ts", line: LAST, symbol: "pick" }));
  return out.join("\n---\n");
}

describe("body on the real engines", () => {
  test("ts-ls: const arrow, class, method, overloads, imported function, brief", async () => {
    expectGolden("ts-ls-body", await tsBodies(false));
  }, 90_000);

  test("tsgo: the same", async () => {
    expectGolden("tsgo-body", await tsBodies(true));
  }, 90_000);

  test("ts-ls: a function from another package of the monorepo", async () => {
    const call = setup("monorepo", createTsProvider({ logger }), {});
    expectGolden(
      "ts-ls-body-mono",
      await call("lsp_definition", {
        file: "packages/app-a/src/index.ts",
        line: 3,
        symbol: "computeTotal",
      }),
    );
  }, 90_000);
});

async function tsNames(ts7: boolean) {
  const call = setup(
    "single",
    createTsProvider({ logger }),
    { "src/names.ts": TS_NAMES },
    ts7,
    false,
  );
  const refs = { file: "src/math.ts", line: 1, symbol: "add" };
  return [
    await call("lsp_references", { ...refs, snippets: false }),
    await call("lsp_references", { ...refs, snippets: true, limit: 4, offset: 2 }),
  ].join("\n---\n");
}

describe("enclosing names on the real engines", () => {
  test("ts-ls: function, repeated method, const, import line", async () => {
    expectGolden("ts-ls-names", await tsNames(false));
  }, 90_000);

  test("tsgo: the same", async () => {
    expectGolden("tsgo-names", await tsNames(true));
  }, 90_000);
});
