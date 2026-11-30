import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedTsDirs, parseJsonc } from "../../src/providers/ts/test-configs";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-tscfg-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
/** One package root with a tsconfig.json; returns whether the provider calls it isolated. */
async function isolated(
  tsconfig: string,
  files: string[] = ["tsconfig.test.json"],
  dirs: string[] = ["src", "test"],
): Promise<boolean> {
  const root = join(base, `r${n++}`);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "tsconfig.json"), tsconfig);
  const listing = { files: ["package.json", "tsconfig.json", ...files], dirs };
  return (await isolatedTsDirs(runtime, root, new Map([["", listing]]))).has("");
}

describe("isolatedTsDirs", () => {
  test("tests excluded and the test config not linked", async () => {
    expect(await isolated(`{ "include": ["src"], "exclude": ["test"] }`)).toBe(true);
  });

  test("a reference or an extends links the test config", async () => {
    const ref = `{ "files": [], "references": [{ "path": "./tsconfig.test.json" }] }`;
    expect(await isolated(ref)).toBe(false);
    expect(await isolated(`{ "extends": "./tsconfig.test.json", "include": ["src"] }`)).toBe(false);
  });

  test("a reference in a comment does not count", async () => {
    const cfg = `{
      // "references": [{ "path": "./tsconfig.test.json" }],
      /* tsconfig.test.json */
      "include": ["src"],
      "exclude": ["test"],
    }`;
    expect(await isolated(cfg)).toBe(true);
  });

  test("a solution config that references only the build config", async () => {
    const cfg = `{ "files": [], "references": [{ "path": "./tsconfig.build.json" }] }`;
    expect(await isolated(cfg)).toBe(true);
  });

  test("tsconfig.json that owns the tests is not isolated", async () => {
    expect(await isolated(`{ "include": ["src", "test"] }`)).toBe(false);
    expect(await isolated(`{ "compilerOptions": { "strict": true } }`)).toBe(false);
    expect(await isolated(`{ "include": ["**/*.ts"] }`)).toBe(false);
  });

  test("an include that misses the test folder", async () => {
    expect(await isolated(`{ "include": ["src"] }`)).toBe(true);
    expect(await isolated(`{ "include": ["src"] }`, undefined, ["src"])).toBe(false);
  });

  test("test config names", async () => {
    const cfg = `{ "include": ["src"], "exclude": ["test"] }`;
    expect(await isolated(cfg, ["tsconfig.vitest.json"])).toBe(true);
    expect(await isolated(cfg, ["tsconfig.spec.node.json"])).toBe(true);
    expect(await isolated(cfg, ["tsconfig.lib.node.spec.json"])).toBe(true);
    expect(await isolated(cfg, ["tsconfig.unittest.json"])).toBe(true);
    expect(await isolated(cfg, ["tsconfig.latest.json"])).toBe(false);
    expect(await isolated(cfg, [])).toBe(false);
  });

  test("a link to a config in another folder does not count", async () => {
    const cfg = `{ "files": [], "references": [{ "path": "../shared/tsconfig.test.json" }] }`;
    expect(await isolated(cfg)).toBe(true);
  });

  test("an inherited include is treated as leaving tests out", async () => {
    expect(await isolated(`{ "extends": "../../tsconfig.base.json" }`)).toBe(true);
  });

  test("a BOM before the JSON", async () => {
    expect(await isolated(`\uFEFF{ "include": ["src"], "exclude": ["test"] }`)).toBe(true);
  });

  test("a broken tsconfig.json is a plain package", async () => {
    expect(await isolated(`{ "include": [`)).toBe(false);
  });
});

describe("parseJsonc", () => {
  test("keeps // inside strings, drops comments and trailing commas", () => {
    expect(parseJsonc(`{ "a": "http://x", /* c */ "b": [1, 2,], // d\n }`)).toEqual({
      a: "http://x",
      b: [1, 2],
    });
    expect(parseJsonc(`{ "exclude": ["a,]", "b",  // c\n ], }`)).toEqual({ exclude: ["a,]", "b"] });
  });
});
