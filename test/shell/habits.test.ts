// Habits of agents on the `habits` fixture, on both TS engines: `at` windows in a long
// component, and the same text from tsgo and typescript-language-server.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { grepFiles } from "../../src/shell/grep";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";

setDefaultTimeout(realProcessTimeoutMs);

const golden = (name: string, text: string) =>
  expectGoldenIn(join(import.meta.dir, "golden"), name, text);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

/** A shell on a fresh copy of the fixture, on one TS engine. */
function shell(engine: "ts-ls" | "tsgo") {
  const fx = copyFixture("habits", { git: true });
  const provider = createTsProvider({ logger, engine });
  const core = createToolCore({
    runtime,
    logger,
    providers: [provider],
    tools: allTools,
  });
  const sh = (...argv: string[]) =>
    runShell(
      {
        core,
        cwd: fx.dir,
        version: "0.0.0",
        exists: (p) => runtime.exists(p),
        readText: (p) => runtime.readFile(p).catch(() => undefined),
        isFile: async (p) => (await runtime.stat(p))?.isFile === true,
        realpath: (p) => runtime.realpath(p).catch(() => p),
        grep: grepFiles(runtime, provider),
      },
      argv,
    );
  return {
    sh,
    dispose: async () => {
      await core.dispose();
      fx.cleanup();
    },
  };
}

const engines = { tsls: shell("ts-ls"), tsgo: shell("tsgo") };
afterAll(async () => {
  await engines.tsls.dispose();
  await engines.tsgo.dispose();
});

/** The same command on both engines: the texts must be equal; returns that text. */
async function both(...argv: string[]): Promise<string> {
  const [a, b] = await Promise.all([engines.tsls.sh(...argv), engines.tsgo.sh(...argv)]);
  expect(a.stderr).toBe("");
  expect(b.stdout).toBe(a.stdout);
  expect(b.code).toBe(a.code);
  return a.stdout;
}

describe("at in a long component", () => {
  test("a JSX line, a line in a long local, two far lines: windows, the same on both engines", async () => {
    const jsx = await both("at", "src/Page.tsx:100");
    expect(jsx.split("\n").slice(0, 4)).toEqual([
      "src/Page.tsx:100 → function Page (lines 5-246)",
      "  5  export function Page({ id, items }: Props) {",
      "  … lines 6-79",
      '  80        <p data-i="75">{open ? "a" : "b"} 75</p>',
    ]);
    expect(jsx).toContain(
      '  120        <p data-i="115">{open ? "a" : "b"} 115</p>\n  … lines 121-246; another place: groot at src/Page.tsx:<line>\n',
    );
    const local = await both("at", "src/Page.tsx:20");
    expect(local).toContain("  5  export function Page");
    expect(local).toContain("  42    ];\n  … lines 43-246; another place");
    const two = await both("at", "src/Page.tsx:100", "src/Page.tsx:200");
    golden("at-window-jsx", jsx + local + two);
  });
});

describe("test entries", () => {
  test("outline of a test file: titles with ranges at any depth, the same on both engines", async () => {
    const out = await both("outline", "src/cart.test.ts");
    golden("outline-cart", out);
    expect(out).toContain('\n    7-9  it("adds an item")\n');
    expect(out).toContain('\n      17-19  it("works in a function expression")\n');
    // `.each` and `it.todo` have no entry; a map callback in a test is not one.
    expect(out).not.toContain("each");
    expect(out).not.toContain("map()");
    const top = await both("outline", "src/cart.test.ts", "--depth", "1");
    expect(top).toContain('  3-35  describe("cart")\n  37-43');
    expect(top).toContain("+13 nested → --depth 2");
  });

  test("at and grep name the enclosing test the same way", async () => {
    const at = await both("at", "src/cart.test.ts:8");
    expect(at.split("\n")[0]).toBe(
      'src/cart.test.ts:8 → it("adds an item") (lines 7-9) in describe("cart") (lines 3-35)',
    );
    const grep = await both("grep", "toBe\\(5\\)", "src", "--tests");
    expect(grep).toContain('  it(name + " computed") (lines 22-24) in describe("cart")');
  });
});
