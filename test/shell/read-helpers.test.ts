// `groot at` and several names in `groot def`, in process, on a real TypeScript server.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { copyFixture, realProcessTimeoutMs } from "../fixture-helpers";
import { expectGoldenIn } from "../tools/golden";

setDefaultTimeout(realProcessTimeoutMs);

const goldenDir = join(import.meta.dir, "golden");
const golden = (name: string, text: string) => expectGoldenIn(goldenDir, name, text);

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");
const provider = createTsProvider({ logger });

const fx = copyFixture("shell", { git: true });
const core = createToolCore({ runtime, logger, providers: [provider], tools: allTools });
afterAll(async () => {
  await core.dispose();
  fx.cleanup();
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
    },
    argv,
  );

describe("line ranges", () => {
  test("hover found by name says where the name is; with a place it does not repeat it", async () => {
    const byName = await sh("hover", "Store");
    expect(byName.code).toBe(0);
    expect(byName.stdout).toBe("Store → src/store.ts:6\nclass Store\n");
    expect((await sh("hover", "Store", "src/store.ts:6")).stdout).toBe("class Store\n");
  });
});

describe("groot at", () => {
  test("the smallest symbol around each line; two lines in one symbol print it once", async () => {
    // 10: a local in a method; 12: the method again; 11: a one-line arrow in it; 7: a field;
    // 18: a loop in a function; 4: a top-level variable.
    const out = await sh(
      "at",
      "src/store.ts:10",
      "src/store.ts:12",
      "src/store.ts:11",
      "src/store.ts:7",
      "src/store.ts:18:5",
      "src/store.ts:4",
    );
    expect(out.stderr).toBe("");
    expect(out.code).toBe(0);
    golden("at-store", out.stdout);
    expect(out.stdout).toContain("src/store.ts:10,12 → method add (lines 9-13) in class Store");
    expect(out.stdout).toContain(
      "src/store.ts:11 → function clean (lines 11-11) in method add (lines 9-13)",
    );
  });

  test("lines in one symbol are listed in ascending order, whatever the order asked", async () => {
    const out = await sh("at", "src/store.ts:12", "src/store.ts:10", "--no-body");
    expect(out.stdout.split("\n")[0]).toBe(
      "src/store.ts:10,12 → method add (lines 9-13) in class Store (lines 6-14)",
    );
  });

  test("--no-body: the header and the line of the name", async () => {
    const out = await sh("at", "src/store.ts:19", "--no-body");
    expect(out).toEqual({
      stdout:
        "src/store.ts:19 → function collect (lines 16-22)\n  export function collect(paths: string[]): string[] {\n",
      stderr: "",
      code: 0,
    });
  });

  test("a line between the members of a class gives the class", async () => {
    const out = await sh("at", "src/store.ts:8");
    expect(out.code).toBe(0);
    expect(out.stdout.split("\n")[0]).toBe("src/store.ts:8 → class Store (lines 6-14)");
  });

  test("a line outside every symbol is an error, never a neighbour", async () => {
    for (const line of [1, 2, 15, 24])
      expect(await sh("at", `src/store.ts:${line}`)).toEqual({
        stdout: "",
        stderr: `line ${line} of src/store.ts is at the top level of the file, outside every symbol; see groot outline src/store.ts`,
        code: 1,
      });
  });

  test("bad arguments are error lines; the rest is still answered, exit 1", async () => {
    const out = await sh(
      "at",
      "src/nope.ts:3",
      "src/store.ts:99",
      "src/store.ts:10",
      "src/store.ts",
      "src/store.ts:0",
    );
    expect(out.code).toBe(1);
    expect(out.stdout.split("\n")[0]).toBe(
      "src/store.ts:10 → method add (lines 9-13) in class Store (lines 6-14)",
    );
    expect(out.stderr.split("\n")).toEqual([
      "file not found: src/nope.ts",
      "no line 99 in src/store.ts: it has 24 lines",
      "give a line: groot at src/store.ts:<line>",
      "no line 0 in src/store.ts: it has 24 lines",
    ]);
  });
});

describe("groot def with several names", () => {
  test("each name in order, in its single form; a list in place, exit 2", async () => {
    const out = await sh("def", "greet", "urlOf", "src/client/types.ts", "mergePath", "--no-body");
    expect(out.stderr).toBe("");
    expect(out.code).toBe(2);
    golden("def-several", out.stdout);
    const [greet, urlOf, merge] = out.stdout.split("\n\n");
    expect(`${greet}\n`).toBe((await sh("def", "greet", "--no-body")).stdout);
    expect(`${urlOf}\n`).toBe(
      (await sh("def", "urlOf", "src/client/types.ts", "--no-body")).stdout,
    );
    expect(merge).toStartWith('2 matches for "mergePath"; run one:');
  });

  test("a name with no match is an error line; the others are answered, exit 1", async () => {
    const out = await sh("def", "noSuchName", "greet", "noSuchOther", "--no-body");
    expect(out.code).toBe(1);
    expect(out.stdout).toStartWith("greet → src/lib/greet.ts:1:17 (lines 1-3)\n");
    expect(out.stderr.split("\n")).toEqual([
      'no symbol named "noSuchName"; try: groot symbols noSuchName',
      'no symbol named "noSuchOther"; try: groot symbols noSuchOther',
    ]);
  });

  test("a dotted name, and a file given by line", async () => {
    const out = await sh("def", "Store.add", "collect", "src/store.ts:16", "--no-body");
    expect(out.code).toBe(0);
    expect(out.stdout).toBe(
      "add → src/store.ts:9:3 (lines 9-13)\n  add(path: string): string {\n\ncollect → src/store.ts:16:17 (lines 16-22)\n  export function collect(paths: string[]): string[] {\n",
    );
  });
});
