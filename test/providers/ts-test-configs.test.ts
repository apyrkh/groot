import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileOwners, isolatedTsDirs } from "../../src/providers/ts/test-configs";
import { parseJsonc } from "../../src/providers/config-files";
import { withReferences } from "../../src/providers/ts/outside-files";
import { detectRuntime } from "../../src/runtime";
import { root as repoRoot } from "../helpers";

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

/** The test configs that own a file. */
const testsOf = async (root: string, file: string) => (await fileOwners(runtime, root)(file)).tests;

describe("fileOwners: the test config that owns a file its tsconfig.json leaves out", () => {
  const fixture = (name: string) => join(repoRoot, "test/fixtures", name);

  test("a test file of the test-config fixture: tsconfig.test.json", async () => {
    const dir = fixture("test-config");
    expect(await testsOf(dir, join(dir, "test/a.test.ts"))).toEqual([
      join(dir, "tsconfig.test.json"),
    ]);
  });

  test("a source file that tsconfig.json owns: none", async () => {
    const dir = fixture("test-config");
    expect(await testsOf(dir, join(dir, "src/lib.ts"))).toEqual([]);
  });

  test("sep-tests: a spec file next to the source and a test folder file", async () => {
    const dir = fixture("sep-tests");
    const want = [join(dir, "tsconfig.test.json")];
    expect(await testsOf(dir, join(dir, "test/a.test.ts"))).toEqual(want);
    expect(await testsOf(dir, join(dir, "src/c.spec.ts"))).toEqual(want);
    expect(await testsOf(dir, join(dir, "src/lib.ts"))).toEqual([]);
  });

  test("a tsconfig.json that references the test config: none", async () => {
    const root = join(base, `r${n++}`);
    mkdirSync(join(root, "test"), { recursive: true });
    writeFileSync(
      join(root, "tsconfig.json"),
      `{ "include": ["src"], "references": [{ "path": "./tsconfig.test.json" }] }`,
    );
    writeFileSync(join(root, "tsconfig.test.json"), `{ "include": ["test"] }`);
    writeFileSync(join(root, "test/a.test.ts"), "");
    expect(await testsOf(root, join(root, "test/a.test.ts"))).toEqual([]);
  });

  test("a test config with extends and no include of its own (ts-jest style): none", async () => {
    const root = join(base, `r${n++}`);
    mkdirSync(join(root, "scripts"), { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), `{ "include": ["src"] }`);
    writeFileSync(join(root, "tsconfig.jest.json"), `{ "extends": "./tsconfig.json" }`);
    writeFileSync(join(root, "scripts/build.ts"), "");
    expect(await testsOf(root, join(root, "scripts/build.ts"))).toEqual([]);
  });

  test("a nearer jsconfig.json is the file's project: none", async () => {
    const root = join(base, `r${n++}`);
    mkdirSync(join(root, "app"), { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), `{ "include": ["src"] }`);
    writeFileSync(join(root, "tsconfig.test.json"), `{ "include": ["src", "app"] }`);
    writeFileSync(join(root, "app/jsconfig.json"), `{}`);
    writeFileSync(join(root, "app/x.js"), "");
    expect(await testsOf(root, join(root, "app/x.js"))).toEqual([]);
  });

  test("no test config next to the nearest tsconfig.json: none", async () => {
    const root = join(base, `r${n++}`);
    mkdirSync(join(root, "test"), { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), `{ "include": ["src"] }`);
    writeFileSync(join(root, "test/a.test.ts"), "");
    expect(await testsOf(root, join(root, "test/a.test.ts"))).toEqual([]);
  });
});

describe("withReferences", () => {
  const link = { path: "./tsconfig.test.json" };
  test.each([
    ["plain", '{\n  "include": ["src"]\n}\n', [link]],
    ["empty", "{}", [link]],
    ["trailing comma and a comment", '{\n  "include": ["src"], // sources\n}\n', [link]],
    [
      "old references",
      '{ "references": [{ "path": "./a" }], "files": [] }',
      [{ path: "./a" }, link],
    ],
  ])("%s: added at the end, all old places stay", (_name, raw, want) => {
    const text = withReferences(raw, [link.path]) as string;
    expect(parseJsonc(text)).toEqual({ ...(parseJsonc(raw) as object), references: want });
    expect(text.startsWith(raw.slice(0, raw.lastIndexOf("}")))).toBe(true);
  });

  test("no place before the last brace: none", () => {
    expect(withReferences('{ "files": [] }\n// }\n', [link.path])).toBeUndefined();
    expect(withReferences("", [link.path])).toBeUndefined();
  });
});
