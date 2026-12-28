import { describe, expect, test } from "bun:test";
import { tsOutlineTestCalls, tsTestCallback } from "../../src/providers/ts/test-calls";
import type { SourcePlace, SourceRange } from "../../src/providers/types";
import { parsedTests } from "../tools/test-call-truth";
import * as ts from "typescript-6";

const { find, read } = tsOutlineTestCalls;

/** The ranges around a place, as a language server gives them: every node that holds it. */
function rangesAt(sf: ts.SourceFile, at: SourcePlace["at"]): SourceRange[] {
  const offset = sf.getPositionOfLineAndCharacter(at.line, at.character);
  const out: SourceRange[] = [];
  const walk = (n: ts.Node) => {
    if (offset < n.getStart(sf) || offset >= n.end) return;
    out.unshift({
      start: sf.getLineAndCharacterOfPosition(n.getStart(sf)),
      end: sf.getLineAndCharacterOfPosition(n.end),
    });
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}

/** Names of the test calls in the text, checked against the TypeScript parser. */
function names(text: string, testFile = true): string[] {
  const sf = ts.createSourceFile("a.tsx", text, ts.ScriptTarget.Latest, true);
  const lines = text.split("\n");
  const places = find(lines).map((at) => ({ at, ranges: rangesAt(sf, at) }));
  const calls = read(lines, places, testFile);
  expect(calls.map((c) => `${c.range.start.line + 1}-${c.range.end.line + 1}  ${c.name}`)).toEqual(
    parsedTests("a.tsx", text, testFile),
  );
  return calls.map((c) => c.name);
}

describe("test calls of a TS/JS file", () => {
  test("any callback: in place, wrapped, named, missing; options before or after", () => {
    expect(
      names(`test("in place", () => {});
test("wrapped", wrap(async () => {
  await run();
}));
test("named", check);
it.todo("later");
it("pending");
test("before", { timeout: 5 }, check);
test("after", check, { timeout: 5 });
test<Context>("typed", check);
test(
  "own line",
  check,
);
beforeEach(reset);
afterAll(async () => {});
await test.step("part", check);
it("trailing comma",);
`),
    ).toEqual([
      'test("in place")',
      'test("wrapped")',
      'test("named")',
      'it.todo("later")',
      'it("pending")',
      'test("before")',
      'test("after")',
      'test("typed")',
      'test("own line")',
      "beforeEach()",
      "afterAll()",
      'test.step("part")',
      'it("trailing comma")',
    ]);
  });

  test("titles: computed, with commas and brackets in literals, over lines, cut at 300", () => {
    const long = "t".repeat(338);
    expect(
      names(`describe(title, () => {});
describe(Store, () => {});
it("x, " + y, check);
it("a" +
  "b", check);
test(\`nested \${a ? \`x, z\` : \`y\`} end\`, check);
test(/it's/.source, check);
test(
  // don't run
  /* it's */ 'c', check);
test((a ? "x" : "y"), check);
it("${long}", check);
`),
    ).toEqual([
      "describe(title)",
      "describe(Store)",
      'it("x, " + y)',
      'it("a" + "b")',
      "test(`nested ${a ? `x, z` : `y`} end`)",
      "test(/it's/.source)",
      "test('c')",
      'test((a ? "x" : "y"))',
      `it("${long.slice(0, 299)}…)`,
    ]);
  });

  test("tables and conditions: the name without the table", () => {
    expect(
      names(`test.each([1, 2])("n, %d", (n) => {});
test.each\`a
\${1}\`("template", check);
it.for<{ a: 1 }>(rows)(
  'own line',
  check,
);
describe.skipIf(ci)(name + " x", check);
test
  .each([1])("split", check);
test.skipIf(slow).each([1])("both", check);
const rows = test.each([1, 2]);
`),
    ).toEqual([
      'test.each("n, %d")',
      'test.each("template")',
      "it.for('own line')",
      'describe.skipIf(name + " x")',
      'test.each("split")',
      'test.skipIf("both")',
    ]);
  });

  test("no test: members, other methods, no title, a reason, text", () => {
    expect(
      names(`/re/.test("x");
obj.it("x", () => {});
test.use({ a: 1 });
describe.configure({ mode: "serial" });
test(() => {});
test(async function () {});
test();
test({ a: 1 }, check);
test(...args);
test.skip(isMobile, "reason");
test.eachRow("x", check);
latest("x", check);
beforeEach();
const s = 'test("x", check)';
const t = \`
test("x", check);
\`;
// test("x", check)
// the cut is over it.
const jsx = <p>test("x", check)</p>;
interface Runner {
  test(name: string, run: () => void): void;
  it(name: string, run: Run)
  beforeEach(run: Run)
}
const o = { test(a, b) { return a + b; } };
`),
    ).toEqual([]);
    // The end of a sentence above a call is no part of its callee.
    expect(names('// over it.\ndescribe("x", check);')).toEqual(['describe("x")']);
  });

  test("a name of the file's own or a parameter: only a literal title with a written function", () => {
    const helper = "const context = (id: string, name: string) => ({ id, name });\n";
    expect(names(`${helper}context("c-1", "home");\ncontext("c-1");\ncontext(id, name);`)).toEqual(
      [],
    );
    expect(names('names.map((it) => it("x"));\nnames.map(it => it("x"));')).toEqual([]);
    expect(names('names.map(({ it }) => it("x"));')).toEqual([]);
    // The parameter counts only inside its function.
    expect(names('names.map((it) => it.id);\nit("x", check);\nit("y");')).toEqual([
      'it("x")',
      'it("y")',
    ]);
    const own = "function test(name: string, run: () => void) {}\n";
    expect(names(`${own}test("works", () => {});\ntest("not known", check);`)).toEqual([
      'test("works")',
    ]);
    expect(names('const test = base.extend({ a: 1 });\ntest("opens", check);')).toEqual([
      'test("opens")',
    ]);
    // A runner's import wins over a local of the same name elsewhere in the file.
    expect(
      names(
        'import { test } from "bun:test";\ntest("x", check);\nfunction f() { const test = 1; }',
      ),
    ).toEqual(['test("x")']);
  });

  test("an import from another module: a runner in a test file, not in a source file", () => {
    const fixtures = 'import { test, context } from "./fixtures";\n';
    expect(names(`${fixtures}test("x", check);\ntest.skip("y");\ncontext("c-1");`)).toEqual([
      'test("x")',
      'test.skip("y")',
    ]);
    expect(names(`${fixtures}test("x", check);\ntest(value, () => 1);`, false)).toEqual([]);
    expect(names(`${fixtures}test("x", () => {});`, false)).toEqual(['test("x")']);
    // A suite shared by test files uses the runner's own name.
    const shared = 'import { it } from "vitest";\nexport const run = () => { it("x", check); };';
    expect(names(shared, false)).toEqual(['it("x")']);
    expect(names("describe(title, check);", false)).toEqual(["describe(title)"]);
  });

  test("a declaration counts only as code, and only where it holds", () => {
    // Words in a comment, a string or JSX text declare nothing.
    const words = `// let it crash
/* class test */ const s = "const describe = 1";
const jsx = <p>let context be</p>;
`;
    expect(
      names(
        `${words}it("named", check);\nit.todo("later");\ntest(name, () => {});\ndescribe(name, f);`,
      ),
    ).toEqual(['it("named")', 'it.todo("later")', "test(name)", "describe(name)"]);
    // A local of one test body says nothing about the rest of the file.
    expect(
      names(`it("a", () => { const test = makeTest(); test(value, 1); });
it("b", () => { const { context } = setUp(); context(value, 1); });
test("c", check);
context(name, check);`),
    ).toEqual(['it("a")', 'it("b")', 'test("c")', "context(name)"]);
  });

  test("no test in a source file: a parameter or a local with a runner's name", () => {
    const src = (text: string) => names(text, false);
    for (const text of [
      "export function filter<T>(xs: T[], test: (x: T, i: number) => boolean) { return xs.filter((x, i) => test(x, i)); }",
      "export const find = <T,>(xs: T[], test: Pred<T>) => xs.find((x, i) => test(x, i));",
      "class A { private async matches(test: Pred, v: V, c: C) { return test(v, c); } }",
      "const o = { matches(it: Pred, v: V) { return it(v, 1); }, 'b-c'(it: Pred) { return it(v, 1); } };",
      "for (const [name, test] of Object.entries(checks)) { test(name, ctx); }",
      "const { retries = 1, test } = opts;\ntest(name, ctx);",
      "let a: string, test: Pred;\ntest(name, ctx);",
      "try { run(); } catch (it) { it(name, ctx); }",
      "const fit = (a: Box, b: Box) => a;\nfit(box, page);",
      'import { fit } from "./layout";\nfit(box, page);',
      "const after = (state: S, n: number) => state;\nafter(state, 5);",
      "xs.sort((a, b) => before(a, b) ? -1 : 1);\nafter(start, end);\nafter({ a: 1 });",
      'import { after } from "next/server";\nafter(() => log());',
    ])
      expect(src(text)).toEqual([]);
    expect(names('import { fit } from "./layout";\nfit(box, page);')).toEqual([]);
  });

  test("short names, failing tests, and hooks as members or by Mocha's names", () => {
    expect(
      names(`xdescribe("a", f);
fdescribe("b", () => {});
xit("c", f);
fit("d", f);
xtest.each([1])("e", f);
test.failing("f", f);
it.failing.each([1])("g", f);
test.beforeEach(async ({ page }) => {});
test.afterAll("title", f);
test.before(f);
before(() => {});
after(reset);
before("title", function () {});
`),
    ).toEqual([
      'xdescribe("a")',
      'fdescribe("b")',
      'xit("c")',
      'fit("d")',
      'xtest.each("e")',
      'test.failing("f")',
      'it.failing.each("g")',
      "test.beforeEach()",
      "test.afterAll()",
      "test.before()",
      "before()",
      "after()",
      "before()",
    ]);
  });

  test("the text around many tests is read once, not for each", () => {
    const count = 15_000;
    const line = '  test("title", check);';
    // Statements that start with a call and end with a body look like a method.
    const lines = ['describe("all", () => {', ...Array(count).fill(line), "});", "function f() {}"];
    const whole = {
      start: { line: 0, character: 0 },
      end: { line: lines.length - 1, character: 15 },
    };
    const places = find(lines).map((at) => {
      const to = (character: number) => ({ start: at, end: { line: at.line, character } });
      return { at, ranges: at.line === 0 ? [whole] : [to(6), to(line.length - 1), whole] };
    });
    const start = performance.now();
    expect(read(lines, places, true)).toHaveLength(count);
    // Read for each test, it takes about 20 s.
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  test("the kind: a group, a hook, a step or a test", () => {
    const text =
      'test.describe.only("a", f);\ndescribe.each([1])("b", f);\nbeforeAll(f);\ntest.step("c", f);\nit("d", f);';
    const sf = ts.createSourceFile("a.ts", text, ts.ScriptTarget.Latest, true);
    const lines = text.split("\n");
    const places = find(lines).map((at) => ({ at, ranges: rangesAt(sf, at) }));
    expect(read(lines, places, true).map((c) => c.kind)).toEqual([
      "group",
      "group",
      "hook",
      "step",
      "test",
    ]);
  });

  test("the server's name of a test callback, whole or cut", () => {
    const call = (name: string) =>
      tsTestCallback({ kind: 12, name, line: "", lines: [""], index: 0 });
    expect(call('it("adds") callback')).toBe('it("adds")');
    expect(call('test.only("long ti...')).toBe('test.only("long ti...');
    expect(call("beforeEach() callback")).toBe("beforeEach()");
    for (const name of ["<function>", "items.map() callback", "useEffect() callback", "iterate"])
      expect(call(name)).toBeUndefined();
  });
});
