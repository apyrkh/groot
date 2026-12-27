// Habits of agents on the `habits` fixture, on both TS engines: `at` windows in a long
// component, and the same text from tsgo and typescript-language-server.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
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
  let outlines = 0;
  const counted = {
    run: (tool: string, args: Record<string, unknown>, o: Parameters<typeof core.run>[2]) => {
      if (tool === "outline") outlines++;
      return core.run(tool, args, o);
    },
  };
  const sh = (...argv: string[]) =>
    runShell(
      {
        core: counted,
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
    dir: fx.dir,
    /** Outline calls sent to the core since the last read. */
    outlines: () => {
      const n = outlines;
      outlines = 0;
      return n;
    },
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
    expect(out).toContain('\n    28-30  test.each("adds %i")\n');
    // `it.todo` without a callback has no entry; a map callback in a test is not one.
    expect(out).not.toContain("todo");
    expect(out).not.toContain("map()");
    const top = await both("outline", "src/cart.test.ts", "--depth", "1");
    expect(top).toContain('  3-35  describe("cart")\n  37-43');
    expect(top).toContain("+14 nested → --depth 2");
    // A depth asked for to see more (the hint) never hides a test entry.
    expect(await both("outline", "src/cart.test.ts", "--depth", "2")).toBe(out);
    expect(await both("outline", "src/cart.test.ts", "--depth", "3")).toContain(
      '\n      17-19  it("works in a function expression")\n',
    );
  });

  test("table and conditional tests: the range of the whole call, the same on both engines", async () => {
    const out = await both("outline", "src/table.test.ts");
    golden("outline-table", out);
    expect(out).toContain('\n    5-14  test.each("doubles $a")\n');
    expect(out).toContain('\n    15-21  test.each("adds $a, $b")\n');
    expect(out).toContain('\n    22-24  test.skipIf("needs a screen")\n');
    expect(out).toContain('\n  32-39  describe.each("size %d")\n    33-35  test("fits")\n');
    for (const no of ["<function>", "property", "in a string", "in a comment"])
      expect(out).not.toContain(no);
    for (const name of [
      'describe.each("options after the callback")\n    55-55  test("kept")',
      'test.each("split callee")',
      'test.each("after a comment")',
      "test(`nested ${rows ? `x, z` : `y`} end`)",
      "test.each(`table ${rows ? `x, z` : `y`} end`)",
      'far title far end")',
      "more words last`)",
    ])
      expect(out).toContain(`${name}\n`);
    // A title past the servers' cut is whole; one past 300 characters is cut.
    expect(out).toContain('come from the source: here")\n');
    expect(out).toMatch(/ it\("(long title )+l?[a-z ]*…\)/);
  });

  test("at and grep name a table test by a line of the table or of the callback", async () => {
    const at = await both("at", "src/table.test.ts:7", "src/table.test.ts:12");
    const head = 'test.each("doubles $a") (lines 5-14) in describe("price") (lines 3-30)';
    expect(at).toContain(head);
    const grep = await both("grep", "a: 2|a \\* 2", "src/table.test.ts", "--tests");
    expect(grep).toContain('test.each("doubles $a") (lines 5-14) in describe("price")');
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

describe("exports and several files", () => {
  test("export marks and re-exports, the same on both engines; no entry for export statements", async () => {
    const out = await both("outline", "src/exp.ts", "src/defaults.ts", "src/index.ts");
    golden("outline-exports", out);
    expect(out).toContain("  4-6  export function c as cc\n");
    expect(out).toContain("  2  export default class Store\n");
    expect(out).toContain(
      '  5-8  export { sharedSuite, sharedSuite as suite } from "./cart.test"\n',
    );
    expect(out).toContain("src/index.ts — 5 symbols\n");
  });

  test("--exports: exported entries only; a file without exports; with --depth an error", async () => {
    const out = await both(
      "outline",
      "src/exp.ts",
      "src/main.ts",
      "src/x.cjs",
      "src/index.ts",
      "--exports",
    );
    golden("outline-exports-only", out);
    expect(out).toContain("src/exp.ts — 10 exports\n");
    expect(out).not.toContain("class E");
    // The CommonJS file keeps its section: it says why it shows no exports.
    expect(out).toContain("src/x.cjs — no exports found (CommonJS exports are not read)\n");
    expect(out.trimEnd().split("\n").at(-1)).toBe("(1 file with no exports)");
    expect(await both("outline", "src/main.ts", "--exports")).toBe("src/main.ts — no exports\n");
    const err = await engines.tsls.sh("outline", "src/exp.ts", "--exports", "--depth", "2");
    expect(err.stderr).toBe("--exports and --depth cannot be used together");
    expect(err.code).toBe(1);
  });

  test("odd forms: template text and comments are not exports; imported names, destructuring and an anonymous default are", async () => {
    expect(await both("outline", "src/forms.ts", "--exports")).toBe(
      [
        "src/forms.ts — 5 exports",
        "  9  export const left, right",
        "  10  export a, a as again",
        "  11-13  export default function () {",
        "",
      ].join("\n"),
    );
    // `export default typeDefs;` is a default by name, not a `type` declaration.
    writeFileSync(
      join(engines.tsgo.dir, "src/td.ts"),
      "const typeDefs = 1;\nexport default typeDefs;\n",
    );
    expect((await engines.tsgo.sh("outline", "src/td.ts")).stdout).toBe(
      "src/td.ts — 1 symbol\n  1  export default const typeDefs\n",
    );
  });

  test("several files: depth 1, an empty line between; a folder and a missing file are errors", async () => {
    const out = await engines.tsgo.sh(
      "outline",
      "src/nope.ts",
      "src",
      "src/main.ts",
      "src/defaults.ts",
    );
    expect(out.stdout).toBe(
      "src/main.ts — 2 symbols\n  2  const started\n  4-6  function run\n\nsrc/defaults.ts — 1 symbol\n  2  export default class Store\n",
    );
    expect(out.stderr).toBe(
      "file not found: src/nope.ts\nsrc is a folder; pass its files, e.g. groot outline src/*.ts",
    );
    expect(out.code).toBe(1);
  });

  test("one budget of 300 entry lines; files after it are not asked", async () => {
    const e = engines.tsgo;
    mkdirSync(join(e.dir, "src/gen"), { recursive: true });
    const files: string[] = [];
    for (let f = 1; f <= 40; f++) {
      const name = `src/gen/f${String(f).padStart(2, "0")}.ts`;
      const fns = Array.from({ length: 12 }, (_, k) => `export function f${f}_${k}(): void {}`);
      writeFileSync(join(e.dir, name), `${fns.join("\n")}\n`);
      files.push(name);
    }
    e.outlines();
    const out = await e.sh("outline", ...files);
    expect(out.code).toBe(0);
    expect(out.stdout.match(/ — 12 symbols/g)?.length).toBe(25);
    expect(out.stdout.trimEnd().split("\n").at(-1)).toBe(
      "+15 more files not shown, from src/gen/f26.ts; outline them in another call",
    );
    // 25 shown and the one that did not fit.
    expect(e.outlines()).toBe(26);
  });
});
