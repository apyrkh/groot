// Every form of a test call, and `refs --tests`, on the real engines.
import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { outlineTool, type OutlineData } from "../../src/tools/outline";
import { root } from "../helpers";
import { parsedTests, shownTests } from "../tools/test-call-truth";
import { ENGINES, tempShell } from "./temp-shell";

const FORMS = `import { describe, it, test } from "bun:test";
const check = () => {};
test("wrapped", wrap(() => {
  const rows = [1].map((n) => n);
}));
test(
  "own line",
  () => {},
);
describe("sizes", () => {
  beforeEach(check);
  [1, 2].forEach((n) => {
    test(\`size \${n}\`, () => {});
  });
  test("options", { timeout: 5 }, wrap(outer(() => {})));
});
[1, 2].forEach((n) => {
  it("top " + n, check);
});
it.todo("later");
const context = (id: string, name: string) => ({ id, name });
context("c-1", "home");
/re/.test("not a test");
const s = 'test("in a string", check)';
function wrap(f: () => void) { return f; }
function outer(f: () => void) { return f; }
`;

// Runner names as globals, and the same names as ordinary ones.
const SCOPES = `// let it crash
it("a", () => { const test = make(); test(value, 1); });
test("b", check);
{
  const { retries = 1, context } = make();
  context(value, 1);
}
context(value, check);
for (const [name, describe] of rows) { describe(name, 1); }
describe(value, check);
export function filter<T>(xs: T[], test: (x: T, i: number) => boolean) {
  return xs.filter((x, i) => test(x, i));
}
class A { matches(test: any, v: string) { return test(v, 1); } }
test.beforeEach(check);
before(() => {});
after(value, 1);
xit("c", check);
`;

const ADD = `export const add = (a: number, b: number) => a + b;
export const twice = (a: number) => add(a, a);
export const unused = 1;
`;

const ADD_TEST = `import { beforeEach, describe, expect, test } from "bun:test";
import { add, twice, unused } from "./add";

test("adds twice", () => {
  expect(add(1, 1)).toBe(2);
  expect(add(1, 2)).toBe(3);
});
describe("cart", () => {
  function make() {
    return add(1, 2);
  }
  beforeEach(() => {
    add(0, 0);
  });
  test.each([add(1, 1)])("row %d", wrap((n: number) => {}));
  test("steps", async () => {
    await test.step("one", () => add(1, 1));
    make();
  });
  test("by twice", () => twice(1));
});
function wrap(f: (n: number) => void) { return f; }
`;

const CONTRACT = `import { it } from "bun:test";
import { add } from "./add";
export function contract() {
  it("keeps order", () => add(1, 2));
}
export const base = add(1, 1);
`;

const FILES = {
  "src/forms.test.ts": FORMS,
  "src/scopes.test.ts": SCOPES,
  "src/add.ts": ADD,
  "src/add.test.ts": ADD_TEST,
  "src/contract.ts": CONTRACT,
  "src/other.test.ts": 'import { add } from "./add";\n',
};

const DIRECT =
  "(direct uses only: a test that reaches it through another function is not listed)\n";

for (const engine of ENGINES)
  describe(`tests in files on ${engine}`, () => {
    const fx = tempShell(engine, FILES);
    afterAll(() => fx.cleanup());
    const answer = async (...argv: string[]) => {
      const out = await fx.sh(...argv);
      expect(out.stderr).toBe("");
      expect(out.code).toBe(0);
      return out.stdout;
    };

    test("outline: every form with the range of its call, no entry for a wrapper or options", async () => {
      expect(await answer("outline", "src/forms.test.ts")).toBe(`src/forms.test.ts — 13 symbols
  2  function check
  3-5  test("wrapped")
  6-9  test("own line")
  10-16  describe("sizes")
    11-11  beforeEach()
    13-13  test(\`size \${n}\`)
    15-15  test("options")
  18-18  it("top " + n)
  20-20  it.todo("later")
  21  function context
  24  const s
  25  function wrap
  26  function outer
`);
    });

    test("outline: a runner's name declared in one scope is a runner outside it", async () => {
      const out = await answer("outline", "src/scopes.test.ts");
      const shown = out.split("\n").flatMap((l) => /^ +(\d+-\d+ {2}.*[)])$/.exec(l)?.[1] ?? []);
      expect(shown).toEqual(parsedTests("a.ts", SCOPES, true));
      expect(shown).toEqual([
        '2-2  it("a")',
        '3-3  test("b")',
        "8-8  context(value)",
        "10-10  describe(value)",
        "15-15  test.beforeEach()",
        "16-16  before()",
        '18-18  xit("c")',
      ]);
    });

    test("at and grep: the test around a line, wrapped or named", async () => {
      const at = await answer("at", "src/forms.test.ts:5", "src/forms.test.ts:7", "--no-body");
      expect(at).toContain('src/forms.test.ts:5 → test("wrapped") (lines 3-5)\n');
      expect(at).toContain('src/forms.test.ts:7 → test("own line") (lines 6-9)\n');
      // In a loop: the describe around it, not `forEach() callback`.
      expect(
        await answer("at", "src/forms.test.ts:13", "src/forms.test.ts:18", "--no-body"),
      ).toMatch(
        /size \$\{n\}`\) \(lines 13-13\) in describe\("sizes"\) \(lines 10-16\)\n[^]*it\("top " \+ n\) \(lines 18-18\)\n/,
      );
      expect(await answer("grep", "timeout", "src/forms.test.ts")).toContain(
        'test("options") (lines 15-15) in describe("sizes") (lines 10-16)',
      );
    });

    test("refs --tests: one line per test, hooks with their group, helpers outside", async () => {
      expect(await answer("refs", "add", "--tests")).toBe(`add: 7 uses in 2 test files
src/add.test.ts
  4-7  test("adds twice")
  12-14  beforeEach() in describe("cart")
  15-15  test.each("row %d")
  16-19  test("steps")
  outside every test: make 10:12
src/contract.ts
  4-4  it("keeps order")
only imported in src/other.test.ts
${DIRECT}`);
    });

    test("refs --tests: no test, an only import, several names, pages", async () => {
      expect(await answer("refs", "twice", "unused", "contract", "--tests"))
        .toBe(`twice: 1 use in 1 test file
src/add.test.ts
  20-20  test("by twice")
${DIRECT}
unused: no test uses it directly (1 ref in all)
only imported in src/add.test.ts
${DIRECT}
no references found for contract
`);
      // The answer without the flag has no line about tests.
      expect(await answer("refs", "add")).not.toContain("test(");
      expect(await answer("refs", "add", "--tests", "--limit", "2", "--offset", "2"))
        .toBe(`add: 7 uses in 2 test files (showing 3-4)
src/add.test.ts
  12-14  beforeEach() in describe("cart")
  outside every test: make 10:12
+3 more → --offset 4
${DIRECT}`);
      const both = await fx.sh("refs", "add", "--tests", "--snippets");
      expect(both).toEqual({
        stdout: "",
        stderr: "--tests and --snippets cannot be used together",
        code: 1,
      });
    });

    test("the entries of this repo's test files are the test calls of the TypeScript parser", async () => {
      const runtime = { ...detectRuntime(), writeStderr: () => {} };
      const logger = createLogger(runtime, "error");
      const providers = [createTsProvider({ logger, engine })];
      const core = createToolCore({ runtime, logger, providers, tools: [outlineTool] });
      const dir = join(root, "test");
      const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) =>
        f.endsWith(".test.ts"),
      );
      expect(files.length).toBeGreaterThan(90);
      try {
        for (const f of files) {
          const file = join(dir, f);
          const res = await core.run("outline", { file }, { root });
          const { nodes } = res.data as OutlineData;
          expect({ f, tests: shownTests(nodes).sort() }).toEqual({
            f,
            tests: parsedTests(file, readFileSync(file, "utf8"), true).sort(),
          });
        }
      } finally {
        await core.dispose();
      }
    });
  });
