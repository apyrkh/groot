import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import {
  tsOutlineExports,
  tsOutlineLabel,
  tsOutlineLocal,
  tsOutlineTest,
  tsOutlineTestCalls,
} from "../../src/providers/ts/outline";
import { detectRuntime } from "../../src/runtime";
import { enclosingSymbol } from "../../src/shell/at";
import { readTools } from "../../src/tools";
import {
  formatOutline,
  OUTLINE_MAX_DEPTH,
  OUTLINE_MAX_LINES,
  type OutlineNode,
} from "../../src/tools/format/outline";
import { type OutlineData, outlineTool } from "../../src/tools/outline";
import { unreadTestsNote } from "../../src/tools/test-calls";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";
import { copyFixture } from "../fixture-helpers";
import { expectGolden } from "./golden";
import { COMPONENT, REACT_STUB, ROW, SHAPES } from "./outline-shapes";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const n = (
  line: number,
  label: string,
  name: string,
  children: OutlineNode[] = [],
): OutlineNode => ({ line, startLine: line, endLine: line, label, name, children });

/** An interface that extends two others, its head over several lines. */
const CARD = `interface Base { label: string }
interface Themed<T> { theme: T }
export interface CardProps
  extends Base,
    Themed<string> {
  title: string;
}
export function card(props: CardProps) {
  return props.title;
}
`;

describe("formatOutline", () => {
  const tree = [
    n(12, "interface", "ParseOptions"),
    n(20, "type", "Config"),
    n(42, "function", "parseConfig"),
    n(80, "class", "ConfigError", [n(82, "constructor", "constructor"), n(90, "method", "format")]),
  ];
  test("two levels", () => {
    expectGolden(
      "fmt-outline-shape",
      formatOutline({ file: "src/config/parse.ts", nodes: tree, depth: 2 }),
    );
  });
  test("depth cut says how to get more", () => {
    expectGolden(
      "fmt-outline-depth",
      formatOutline({ file: "src/config/parse.ts", nodes: tree, depth: 1 }),
    );
  });
  test("one symbol, and none", () => {
    expect(formatOutline({ file: "a.ts", nodes: [n(1, "const", "x")], depth: 2 })).toBe(
      "a.ts — 1 symbol\n  1  const x",
    );
    expect(formatOutline({ file: "a.ts", nodes: [], depth: 2 })).toBe("a.ts — no symbols");
  });
  test("line cap", () => {
    const many = Array.from({ length: OUTLINE_MAX_LINES + 20 }, (_, i) =>
      n(i + 1, "const", `c${i}`),
    );
    const text = formatOutline({ file: "big.ts", nodes: many, depth: 2 });
    expect(text.split("\n")).toHaveLength(OUTLINE_MAX_LINES + 2);
    expectGolden("fmt-outline-cap", text.split("\n").slice(-3).join("\n"));
    expect(formatOutline({ file: "big.ts", nodes: many, depth: 1 }).split("\n").at(-1)).toBe(
      "+20 more symbols from line 301 → read from there",
    );
  });
  test("no depth hint past the largest depth", () => {
    let deep = n(7, "property", "g");
    for (const name of ["f", "e", "d", "c", "b", "a"]) deep = n(1, "property", name, [deep]);
    const text = formatOutline({ file: "a.ts", nodes: [deep], depth: OUTLINE_MAX_DEPTH });
    expect(text.split("\n").at(-1)).toBe("+1 nested below --depth 6 → read the file for them");
    expect(
      formatOutline({ file: "a.ts", nodes: [deep], depth: 5 })
        .split("\n")
        .at(-1),
    ).toBe("+2 nested → --depth 6");
  });
  test("notes follow", () => {
    expect(
      formatOutline({ file: "a.ts", nodes: [], depth: 2, notes: ["(server warming up)"] }),
    ).toBe("a.ts — no symbols\n(server warming up)");
  });
  test("siblings declared on one line share a line; the count and the cap count symbols", () => {
    const tree = [
      n(1, "function", "List", [
        n(2, "const", "a"),
        n(2, "const", "setA"),
        n(3, "const", "b"),
        n(3, "function", "onB"),
      ]),
    ];
    expect(formatOutline({ file: "a.tsx", nodes: tree, depth: 2 })).toBe(
      "a.tsx — 5 symbols\n  1  function List\n    2  const a, setA\n    3  const b\n    3  function onB",
    );
    // With children listed, a symbol keeps its own line.
    const kids = [n(4, "const", "x", [n(5, "property", "p")]), n(4, "const", "y")];
    expect(formatOutline({ file: "a.ts", nodes: kids, depth: 2 }).split("\n")).toHaveLength(4);
    // At the last level the children are not listed: the two share a line and are counted.
    expect(formatOutline({ file: "a.ts", nodes: kids, depth: 1 })).toBe(
      "a.ts — 2 symbols\n  4  const x, y\n+1 nested → --depth 2",
    );
    const pairs = Array.from({ length: OUTLINE_MAX_LINES + 5 }, (_, i) => [
      n(i + 1, "const", `a${i}`),
      n(i + 1, "const", `b${i}`),
    ]).flat();
    const text = formatOutline({ file: "big.ts", nodes: pairs, depth: 1 }).split("\n");
    expect(text[0]).toBe(`big.ts — ${2 * (OUTLINE_MAX_LINES + 5)} symbols`);
    expect(text.at(-1)).toBe("+10 more symbols from line 301 → read from there");
  });
  test("a multi-line symbol shows its range; one-line symbols and joined siblings do not", () => {
    const span = (node: OutlineNode, start: number, end: number): OutlineNode => ({
      ...node,
      startLine: start,
      endLine: end,
    });
    const tree = [
      n(5, "const", "LIMIT"),
      // The doc comment starts the range; the entry starts at the name.
      span(n(10, "function", "load", [n(12, "const", "a"), n(12, "const", "setA")]), 8, 42),
      { ...span(n(50, "class", "Store"), 50, 90), exported: "export" as const },
      span(n(95, "const", "x"), 95, 97),
      span(n(95, "const", "y"), 95, 97),
    ];
    expect(formatOutline({ file: "a.ts", nodes: tree, depth: 2 })).toBe(
      [
        "a.ts — 7 symbols",
        "  5  const LIMIT",
        "  10-42  function load",
        "    12  const a, setA",
        "  50-90  export class Store",
        "  95  const x, y",
      ].join("\n"),
    );
    expect(formatOutline({ file: "a.ts", nodes: tree, depth: 2, exportsOnly: true })).toBe(
      "a.ts — 1 export\n  50-90  export class Store",
    );
  });
});

describe("test entries", () => {
  const t = (startLine: number, endLine: number, name: string, children: OutlineNode[] = []) => ({
    line: startLine,
    startLine,
    endLine,
    label: "test",
    name,
    children,
  });
  const tree = [
    t(3, 46, 'describe("cart")', [
      t(4, 6, "beforeEach()"),
      t(7, 9, 'it("adds an item")', [n(8, "const", "x")]),
      t(16, 20, 'describe("nested")', [t(17, 19, 'it("works")')]),
    ]),
    n(48, "function", "handler"),
  ];

  test("ranges in place of lines, names alone; at any depth when no depth was asked", () => {
    expectGolden(
      "outline-tests",
      `${formatOutline({ file: "src/cart.test.ts", nodes: tree, depth: 2, testsAnyDepth: true })}\n---\n${formatOutline({ file: "src/cart.test.ts", nodes: tree, depth: 1 })}`,
    );
    const deep = formatOutline({ file: "a.test.ts", nodes: tree, depth: 2, testsAnyDepth: true });
    expect(deep).toContain('\n      17-19  it("works")');
    // A local of a test follows the depth.
    expect(deep).toContain("+1 nested → --depth 3");
  });

  test("tsOutlineTestCalls: places by text, names from the call's text", () => {
    const { find, name } = tsOutlineTestCalls;
    expect(
      find(["it.only.each([1])", "x.test.each([1])", "test.eachRow()", "  latest.each(1)"]),
    ).toEqual([{ line: 0, character: 0 }]);
    const named = (callee: string, args: string) => name(callee, `${callee}${args}`);
    expect(named("test.each([1, 2])", '("n, %d", (n) => {})')).toBe('test.each("n, %d")');
    expect(named("test.each`a\n${1}`", '("t", fn)')).toBe('test.each("t")');
    expect(named("it.for<{ a: 1 }>(rows)", "(\n  'own line',\n  fn,\n)")).toBe(
      "it.for('own line')",
    );
    expect(named("describe.skipIf(ci)", '(name + " x", fn)')).toBe('describe.skipIf(name + " x")');
    expect(named("test.if(a)", '(\n  "a" +\n  b, fn)')).toBe("test.if(…)");
    // The callee may be split over lines; comments, nested templates and quotes are read.
    expect(find(["x;", "  test", "    .each([1])"])).toEqual([{ line: 1, character: 2 }]);
    expect(named("test\n  .each([1])", '("split", fn)')).toBe('test.each("split")');
    expect(named("test.each([1])", "(\n  // don't run\n  /* it's */ 'c', fn)")).toBe(
      "test.each('c')",
    );
    const nested = "`tbl ${a ? `x, z` : `y`} end`";
    expect(named("test.each([1])", `(${nested}, fn)`)).toBe(`test.each(${nested})`);
    expect(named("test.each([1])", "(/it's/.source, fn)")).toBe("test.each(…)");
    // The call that makes the test function is not a test.
    expect(named("test.each", "([1, 2])")).toBeUndefined();
  });

  test("tsOutlineTest: the shown name from the server's callback name, the same for both engines", () => {
    const sym = (name: string, line = "") => ({ kind: 12, name, line, lines: [line], index: 0 });
    expect(tsOutlineTest(sym('it("adds an item") callback'))).toBe('it("adds an item")');
    expect(tsOutlineTest(sym('test.describe.only("x") callback'))).toBe('test.describe.only("x")');
    expect(tsOutlineTest(sym('test.step("open") callback'))).toBe('test.step("open")');
    expect(tsOutlineTest(sym("beforeEach() callback"))).toBe("beforeEach()");
    expect(tsOutlineTest(sym("it() callback", '  it(name + " computed", () => {'))).toBe(
      'it(name + " computed")',
    );
    expect(tsOutlineTest(sym("describe() callback", "  describe("))).toBe("describe(…)");
    // A comma inside a string is not the end of the first argument.
    expect(tsOutlineTest(sym("it() callback", '  it("x, " + y, () => {'))).toBe('it("x, " + y)');
    const title = `"${"t".repeat(158)}"`;
    const source = `  it(${title}, () => {`;
    // tsgo cuts the name and drops its end; typescript-language-server keeps `) callback`.
    expect(tsOutlineTest(sym(`it(${title.slice(0, 140)}...`, source))).toBe(`it(${title})`);
    expect(tsOutlineTest(sym(`it(${title.slice(0, 140)}...) callback`, source))).toBe(
      `it(${title})`,
    );
    expect(tsOutlineTest(sym(`it(${title}) ca...`))).toBe(`it(${title})`);
    // A title is whole when the server did not cut it, also with a template in a template.
    const nested = "`nested ${a ? `x` : `y`} end`";
    expect(tsOutlineTest(sym(`it(${nested}) callback`))).toBe(`it(${nested})`);
    // Not found in the source: the server's part of it, marked as cut.
    expect(tsOutlineTest(sym('it("abc...'))).toBe('it("abc…)');
    const long = `"${"t".repeat(338)}"`;
    expect(tsOutlineTest(sym(`it(${long}) callback`))).toBe(`it(${long.slice(0, 300)}…)`);
    for (const other of ["<function>", "items.map() callback", "useEffect() callback", "iterate"])
      expect(tsOutlineTest(sym(other))).toBeUndefined();
  });
});

describe("tsOutlineLocal", () => {
  const keep = (line: string, name: string, label: string, parent = "function", more = []) =>
    tsOutlineLocal({ kind: 13, name, line, lines: [line, ...more], index: 0, parent }, label);
  test("named inner functions stay, made-up callback names do not", () => {
    expect(keep("  function handleSubmit(e) {", "handleSubmit", "function")).toBe(true);
    expect(keep("  const onKey = (e) => {", "onKey", "function")).toBe(true);
    expect(keep("  handleClick = () => {", "handleClick", "method", "method")).toBe(true);
    expect(keep("  {items.map((t) => (", "items.map() callback", "function")).toBe(false);
    expect(keep("  <b onClick={() => 1} />", "<function>", "function")).toBe(false);
    expect(keep("  fetch(u).then(() => {", "then() callback", "function")).toBe(false);
  });
  test("hook values and statement hook callbacks stay", () => {
    expect(keep('  const [query, setQuery] = useState("");', "setQuery", "const")).toBe(true);
    expect(keep("  const ref = React.useRef<T>(null);", "ref", "const")).toBe(true);
    expect(keep("  const data = await use3d(x);", "data", "const")).toBe(true);
    expect(keep("  useEffect(() => {", "useEffect() callback", "function")).toBe(true);
    expect(
      keep("  React.useLayoutEffect(() => {", "React.useLayoutEffect() callback", "function"),
    ).toBe(true);
    // A hook callback under a hook value: the value is the target.
    expect(
      keep("  const v = useMemo(() => 1, []);", "useMemo() callback", "function", "const"),
    ).toBe(false);
    const at = (lines: string[], index: number, name: string) =>
      tsOutlineLocal(
        { kind: 13, name, line: lines[index] as string, lines, index, parent: "function" },
        "const",
      );
    expect(at(["  const {", "    current,", "  } = useRef(null);"], 1, "current")).toBe(true);
    expect(at(["  const {", "    size = 1,", "    page,", "  } = useX();"], 2, "page")).toBe(true);
    // Review cases: a default value, a type with an arrow, a chain of names.
    expect(keep("  const { data = [], isLoading } = useQuery(q);", "data", "const")).toBe(true);
    expect(keep("  const cb: Ref<() => void> = useRef(noop);", "cb", "const")).toBe(true);
    expect(keep("  const { data } = trpc.post.list.useQuery();", "data", "const")).toBe(true);
  });
  test("other locals stay out", () => {
    expect(keep("  const total = items.length;", "total", "const")).toBe(false);
    expect(keep("  const user = useful(x);", "user", "const")).toBe(false);
    expect(keep("  let n;", "n", "let", "function", ["  n = useFoo();"] as never)).toBe(false);
    expect(keep("  class Local {}", "Local", "class")).toBe(false);
    // No semicolons: a hook on the next statement is not this name's value.
    expect(
      keep("  let timer", "timer", "let", "function", ["  const r = useRef(0)"] as never),
    ).toBe(false);
    expect(
      keep("  const { a } = props", "a", "const", "function", ["  const [b] = useX()"] as never),
    ).toBe(false);
  });
});

describe("tsOutlineLabel", () => {
  const label = (line: string, name: string, kind = 13, parent?: string) =>
    tsOutlineLabel({ kind, name, line, lines: [line], index: 0, parent });
  /** Label of the symbol on the last of these lines. */
  const labelIn = (lines: string[], name: string) =>
    tsOutlineLabel({
      kind: 13,
      name,
      line: lines.at(-1) as string,
      lines,
      index: lines.length - 1,
    });
  test("declarations", () => {
    expect(label("export type Config = { a: number };", "Config")).toBe("type");
    expect(label("export declare const enum Color { Red }", "Color")).toBe("enum");
    expect(label("export abstract class A {}", "A", 5)).toBe("class");
    expect(label("export async function* gen() {}", "gen", 12)).toBe("function");
    expect(label('declare module "foo" {', '"foo"', 2)).toBe("namespace");
    expect(label("export const LIMIT = 10;", "LIMIT", 14)).toBe("const");
    expect(label("let counter = 0;", "counter")).toBe("let");
    expect(label("export const f = async (x: number) => x;", "f", 14)).toBe("function");
    expect(label("export const g = function () {};", "g")).toBe("function");
    expect(label("const $a = 1;", "$a")).toBe("const");
    expect(label("export const h: Handler = (c) => c;", "h")).toBe("function");
    expect(label("const k = <T,>(x: T): T => x;", "k")).toBe("function");
    expect(label("const m = x => x;", "m")).toBe("function");
    expect(label("const w = async ({ a }: { a: (n: number) => void }) => a;", "w")).toBe(
      "function",
    );
  });
  test("a name of a pattern with default values is labelled by its keyword", () => {
    expect(label("  const { data = [], isLoading } = useQuery();", "isLoading")).toBe("const");
    expect(labelIn(["  let {", "    size = 1,", "    page,"], "page")).toBe("let");
    expect(labelIn(["  const { a } = b", "    page,"], "page")).toBeUndefined();
  });
  test("a function value whose parameters span lines is a function", () => {
    const lines = [
      "export const setMetric: SetMetric = (",
      "  c: Context,",
      "  n?: number",
      ") => {",
    ];
    const at = (l: string[]) =>
      tsOutlineLabel({ kind: 14, name: "setMetric", line: l[0] as string, lines: l, index: 0 });
    expect(at(lines)).toBe("function");
    expect(at(["const setMetric = foo(", "  a,", ")", "const x = (y) => y"])).toBe("const");
  });
  test("a function value with nested brackets or a long parameter list is a function", () => {
    expect(
      label(
        "const Lead = ({ a, b }: { a: string; onDone: (() => void) | undefined }) => {",
        "Lead",
      ),
    ).toBe("function");
    expect(label("const k = <T extends () => void,>(f: T): ReturnType<T> => f;", "k")).toBe(
      "function",
    );
    expect(
      label("const r = async ({ x = [1, (2)] }: { x?: number[] }): Promise<void> => {", "r"),
    ).toBe("function");
    expect(label('const s = (a = ")", b = `(x`) => a;', "s")).toBe("function");
    expect(label("const g = async function* () {};", "g")).toBe("function");
    expect(label("const c = (a) /* x */ => a;", "c")).toBe("function");
    // Code without semicolons: a type with no value ends at its line, not at the next `=`.
    const multi = (kind: number, name: string, lines: string[]) =>
      tsOutlineLabel({ kind, name, line: lines[0] as string, lines, index: 0 });
    expect(multi(8, "state", ["  state: State", "  handleClick = () => {}"])).toBeUndefined();
    expect(multi(14, "x", ["let x: Foo", "const f = () => 1"])).toBe("let");
    expect(multi(14, "u", ["const u:", "  | A", "  | B = () => 1"])).toBe("function");
    expect(multi(14, "v", ["const v: A |", "  B = () => 1"])).toBe("function");
    const long = [
      "export const ChoiceRow = ({",
      ...Array.from({ length: 28 }, (_, i) => `  p${i},`),
      "}: Props) => {",
    ];
    expect(
      tsOutlineLabel({
        kind: 14,
        name: "ChoiceRow",
        line: long[0] as string,
        lines: long,
        index: 0,
      }),
    ).toBe("function");
    expect(label("  onPress = ({ id }: { id: (() => string) | null }) => {", "onPress", 7)).toBe(
      "method",
    );
    // Not functions: an object, a call, a parenthesised expression, a ternary.
    expect(label("const a = (b + c) * 2;", "a", 14)).toBe("const");
    expect(label("const o = { run: () => 1 };", "o", 14)).toBe("const");
    expect(label("const r = make(() => 1);", "r", 14)).toBe("const");
    expect(label("const t = (a) ? () => 1 : null;", "t", 14)).toBe("const");
    expect(label("  static make = create((x: number) => x);", "make", 7)).toBeUndefined();
  });
  test("a value that only holds an arrow is not a function", () => {
    expect(label("export const doubled = [1, 2].map((x) => x * 2);", "doubled", 14)).toBe("const");
    expect(label("const on = { click: () => 1 };", "on", 14)).toBe("const");
    expect(label("const n: (a: number) => number = 5;", "n", 14)).toBe("const");
    expect(label("const o: (a: number) => number = (a) => a;", "o", 14)).toBe("function");
  });
  test("accessors and function-valued members are methods", () => {
    expect(label("  get size(): number {", "size", 7)).toBe("method");
    expect(label("  set size(v: number) {", "size", 7)).toBe("method");
    expect(label("  onClick = (e: number) => {", "onClick", 7)).toBe("method");
    expect(label("  private handle?: Fn = async () => {", "handle", 8)).toBe("method");
    expect(label("  static count = 0;", "count", 7)).toBeUndefined();
    expect(label("  onKey: (e: Event) => void;", "onKey", 7)).toBeUndefined();
    expect(label("  constructor(public msg: string) {", "msg", 7)).toBeUndefined();
  });
  test("names of a destructuring pattern take its keyword (tsgo says var, ts-ls const)", () => {
    expect(label('  const [query, setQuery] = useState("");', "setQuery")).toBe("const");
    expect(label("  let { a: renamed, b } = obj;", "renamed", 14)).toBe("let");
    expect(labelIn(["  const {", "    data,", "    error"], "error")).toBe("const");
    expect(labelIn(["  x = 1;", "    data,"], "data")).toBeUndefined();
    expect(label("  const total = [a, b];", "b")).toBeUndefined();
  });
  test("a property named like a label keeps its name", () => {
    expect(formatOutline({ file: "a.ts", nodes: [n(1, "property", "property")], depth: 2 })).toBe(
      "a.ts — 1 symbol\n  1  property property",
    );
  });
  test("enum members", () => {
    expect(label("  Red,", "Red", 14, "enum")).toBe("member");
    expect(label("enum Color { Red, Green }", "Green", 14, "enum")).toBe("member");
  });
  test("import bindings, also from an import split over lines", () => {
    const head = ["import {", "  add,"];
    expect(labelIn(head, "add")).toBeNull();
    expect(labelIn([...head, "  type Foo as Bar,"], "Bar")).toBeNull();
    expect(labelIn(["import Def, {", "  a, b"], "b")).toBeNull();
    // Not in an import list.
    expect(labelIn(["export {", "  a,"], "a")).toBeUndefined();
    expect(labelIn(['import { x } from "y";', "a"], "a")).toBeUndefined();
  });
  test("left to the LSP kind or dropped", () => {
    expect(label("enum Color { Red, Green }", "Green", 14)).toBeUndefined();
    expect(label("  format(): string {", "format", 6)).toBeUndefined();
    expect(label('import { add } from "./math";', "add")).toBeNull();
  });
});

describe("outline on the TS fixtures", () => {
  function setup(name: "single" | "monorepo") {
    const fx = copyFixture(name);
    const core = createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger })],
      tools: [outlineTool],
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    return {
      fx,
      call: (args: Record<string, unknown>) => core.run("outline", args, { root: fx.dir }),
    };
  }

  test("single package", async () => {
    const { call } = setup("single");
    for (const [name, file] of [
      ["math", "src/math.ts"],
      ["index", "src/index.ts"],
    ] as const) {
      const res = await call({ file });
      expect(res.isError).toBeUndefined();
      expectGolden(`single-outline-${name}`, res.text);
    }
  }, 60_000);

  test("monorepo", async () => {
    const { call } = setup("monorepo");
    for (const [name, file] of [
      ["core", "packages/core/src/index.ts"],
      ["app-a", "packages/app-a/src/index.ts"],
    ] as const) {
      const res = await call({ file });
      expect(res.isError).toBeUndefined();
      expectGolden(`mono-outline-${name}`, res.text);
    }
  }, 60_000);

  test("a file of a package not loaded yet, on a fresh server: same as after a project wait", async () => {
    const fx = copyFixture("monorepo");
    const core = createToolCore({
      runtime,
      logger,
      providers: [createTsProvider({ logger })],
      tools: [outlineTool, ...readTools],
    });
    cleanups.push(() => fx.cleanup());
    cleanups.push(() => core.dispose());
    const call = (tool: string, args: Record<string, unknown>) =>
      core.run(tool, args, { root: fx.dir });
    const file = "packages/app-b/src/stats.ts";
    const first = await call("outline", { file });
    expect(first.isError).toBeUndefined();
    expect(first.text).not.toContain("warming");
    // lsp_definition waits for readiness: the project is loaded after it.
    const def = await call("lsp_definition", { file, line: 1, symbol: "sumAll" });
    expect(def.isError).toBeUndefined();
    expect(await call("outline", { file })).toEqual(first);
  }, 60_000);

  test("kinds, nesting, locals and depth", async () => {
    const { fx, call } = setup("single");
    writeFileSync(`${fx.dir}/src/shapes.ts`, SHAPES);
    const file = "src/shapes.ts";
    expectGolden("single-outline-shapes", (await call({ file })).text);
    expectGolden("single-outline-shapes-depth1", (await call({ file, depth: 1 })).text);
    expectGolden("single-outline-shapes-depth3", (await call({ file, depth: 3 })).text);
  }, 60_000);

  test("a TSX component file: handlers and hooks, and props members on hover, equal on both engines", async () => {
    const texts: Record<string, string[]> = {};
    for (const engine of ["tsgo", "ts-ls"] as const) {
      const fx = copyFixture("single");
      writeFileSync(`${fx.dir}/src/react.ts`, REACT_STUB);
      writeFileSync(`${fx.dir}/src/TodoList.tsx`, COMPONENT);
      writeFileSync(`${fx.dir}/src/card.ts`, CARD);
      const core = createToolCore({
        runtime,
        logger,
        providers: [createTsProvider({ logger, engine })],
        tools: [outlineTool, ...readTools],
      });
      cleanups.push(() => fx.cleanup());
      cleanups.push(() => core.dispose());
      const call = async (tool: string, args: Record<string, unknown>) =>
        (await core.run(tool, args, { root: fx.dir })).text;
      const file = "src/TodoList.tsx";
      texts[engine] = [
        await call("outline", { file }),
        await call("outline", { file, depth: 3 }),
        await call("lsp_hover", { file, line: 9, symbol: "TodoListProps" }),
        await call("lsp_hover", { file, line: 59, symbol: "props" }),
        await call("lsp_hover", { file, line: 19, symbol: "FilterProps" }),
        await call("lsp_hover", { file, line: 3, symbol: "Todo" }),
        await call("lsp_hover", { file: "src/card.ts", line: 8, symbol: "props" }),
      ];
    }
    const [outline, depth3, hoverName, hoverParam, hoverAlias, hoverTodo, hoverCard] =
      texts.tsgo as string[];
    expectGolden("tsx-outline", outline as string);
    expectGolden("tsx-outline-depth3", depth3 as string);
    expectGolden("tsx-hover-interface", hoverName as string);
    expectGolden("tsx-hover-param", hoverParam as string);
    expect(hoverAlias).not.toContain("member");
    expect(hoverTodo).toContain("2 members of Todo, src/TodoList.tsx:3");
    // An interface that extends others: its own members, and the head says what it extends.
    expect(hoverCard).toBe(
      "(parameter) props: CardProps\n1 own member of CardProps extends Base, Themed<string>, src/card.ts:3\n  6  title: string;",
    );
    expect(texts["ts-ls"]).toEqual(texts.tsgo as string[]);
  }, 90_000);

  test("an arrow component with a long, nested props list is a function; a big style object is one entry", async () => {
    const texts: Record<string, string[]> = {};
    for (const engine of ["tsgo", "ts-ls"] as const) {
      const fx = copyFixture("single");
      writeFileSync(`${fx.dir}/src/react.ts`, REACT_STUB);
      writeFileSync(`${fx.dir}/src/Row.tsx`, ROW);
      const core = createToolCore({
        runtime,
        logger,
        providers: [createTsProvider({ logger, engine })],
        tools: [outlineTool],
      });
      cleanups.push(() => fx.cleanup());
      cleanups.push(() => core.dispose());
      const file = "src/Row.tsx";
      const result = await core.run("outline", { file }, { root: fx.dir });
      const deep = await core.run("outline", { file, depth: 3 }, { root: fx.dir });
      // `at` reads every symbol: the group does not change its answer on a style key.
      const nodes = (result.data as OutlineData).nodes;
      const at = enclosingSymbol(nodes, 65);
      texts[engine] = [result.text, deep.text, `${at?.symbol.label} ${at?.symbol.name}`];
    }
    const [outline, depth3, at] = texts.tsgo as string[];
    expectGolden("row-outline", outline as string);
    expect(outline).toContain(
      "\n  5-57  export function Row\n    50  const open, setOpen\n    51-54  function handlePress\n  59-71  export const styles\n    60-70  11 properties\n",
    );
    expect(outline).not.toMatch(/p0|onDone|sum|<function>|callback/);
    // Ten properties and the members of an interface are listed one by one.
    expect(outline).toContain("    74  property key0\n");
    expect(outline).toContain("    87  property f0\n");
    expect(depth3).toContain("\n      60  property key0\n");
    expect(at).toBe("const styles");
    expect(texts["ts-ls"]).toEqual(texts.tsgo as string[]);
  }, 90_000);

  test("errors are one line", async () => {
    const { call } = setup("single");
    const missing = await call({ file: "src/nope.ts" });
    expect(missing.isError).toBe(true);
    expect(missing.text.split("\n")).toHaveLength(1);
    const bad = await call({ file: "src/math.ts", depth: 0 });
    expect(bad).toEqual({ text: "--depth: must be from 1 to 6", isError: true });
  }, 60_000);
});

describe("outline with the fake server", () => {
  let env: TestEnv;
  afterEach(() => env?.cleanup());

  async function run(scenario: Scenario, args: Record<string, unknown> = { file: "a.fake" }) {
    env = makeEnv({ diagnosticsMs: 0, ...scenario }, { quietMs: 50 });
    env.file("a.fake", "one\ntwo\nthree\nfour\n");
    env.file("fake.root", "");
    const core = createToolCore({
      runtime: env.runtime,
      logger: env.logger,
      providers: [env.provider],
      tools: [outlineTool],
    });
    cleanups.push(() => core.dispose());
    return core.run("outline", args, { root: env.root });
  }
  const range = (line: number) => ({
    start: { line, character: 0 },
    end: { line, character: 3 },
  });

  test("a tree: sorted by line, kind names, only inner functions of a body kept", async () => {
    const sym = (name: string, kind: number, line: number, children: unknown[] = []) => ({
      name,
      kind,
      range: range(line),
      selectionRange: range(line),
      children,
    });
    const res = await run({
      documentSymbol: [
        sym("late", 12, 3, [
          sym("local", 13, 3, [sym("deep", 12, 3)]),
          sym("inner", 12, 3, [sym("x", 13, 3)]),
        ]),
        sym("Box", 5, 0, [sym("size", 7, 2), sym("grow", 6, 1, [sym("tmp", 13, 1)])]),
      ],
    });
    expect(res.text).toBe(
      // Without a provider rule: named inner functions stay, other locals go with their subtree.
      "a.fake — 5 symbols\n  1  class Box\n    2  method grow\n    3  property size\n  4  function late\n    4  function inner",
    );
  });

  test("a flat answer lists every symbol at top level", async () => {
    const info = (name: string, kind: number, line: number, containerName?: string) => ({
      name,
      kind,
      location: { uri: "file:///x", range: range(line) },
      ...(containerName ? { containerName } : {}),
    });
    const res = await run({
      documentSymbol: [info("b", 12, 2), info("a", 5, 0), info("m", 6, 1, "a")],
    });
    expect(res.text).toBe("a.fake — 3 symbols\n  1  class a\n  2  method a.m\n  3  function b");
  });

  test("test calls the server does not name: placed by its ranges; none asked or a failure keeps its symbols", async () => {
    const at = (line: number, from: number, to: number, endLine = line) => ({
      start: { line, character: from },
      end: { line: endLine, character: to },
    });
    const sym = (name: string, r: object, children: unknown[] = []) => ({
      name,
      kind: 12,
      range: r,
      selectionRange: r,
      children,
    });
    const documentSymbol = [
      sym("group", at(0, 0, 1, 3), [
        sym("inTable", at(1, 2, 3)),
        sym("<anonymous>", at(1, 6, 1, 2), [sym("kept", at(2, 0, 1))]),
      ]),
    ];
    const selectionRange = [
      { range: at(1, 0, 4), parent: { range: at(1, 0, 1, 2) } },
      { range: at(1, 1, 2) },
    ];
    const outline = async (scenario: Scenario, places = 2) => {
      env = makeEnv({ diagnosticsMs: 0, documentSymbol, ...scenario }, { quietMs: 50 });
      env.file("a.fake", "{\ncall(x)\n}\n}\n");
      env.file("fake.root", "");
      const core = createToolCore({
        runtime: env.runtime,
        logger: env.logger,
        providers: [
          {
            ...env.provider,
            outlineTestCalls: {
              find: () => Array.from({ length: places }, () => ({ line: 1, character: 0 })),
              name: (callee, call) => `T(${callee}|${call.replace("\n", "/")})`,
            },
          },
        ],
        tools: [outlineTool],
      });
      cleanups.push(() => core.dispose());
      const res = await core.run("outline", { file: "a.fake", depth: 4 }, { root: env.root });
      return res.text;
    };
    expect(await outline({ selectionRange })).toBe(
      "a.fake — 3 symbols\n  1-4  function group\n    2-3  T(call|call(x)/})\n      3  function kept",
    );
    // No place in the text: the ranges are not asked for (this answer would add an entry).
    const plain = await outline({ selectionRange }, 0);
    expect(plain).not.toContain("T(");
    expect(plain).toContain("function inTable");
    // No answer is said: a missing test must not look like no test.
    const note =
      "\n(tests may be missing, see line 2: the language server gave no ranges for them)";
    expect(await outline({})).toBe(plain + note);
    expect(await outline({ selectionRange: "error" })).toBe(plain + note);
    expect(await outline({ selectionRange: null })).toBe(plain + note);
  });

  test("the note on missing tests names at most 10 lines", () => {
    expect(unreadTestsNote([3, 8])).toContain("see lines 3, 8:");
    expect(unreadTestsNote(Array.from({ length: 12 }, (_, i) => i + 1))).toContain("9, 10, …:");
  });

  test("an empty answer", async () => {
    expect((await run({ documentSymbol: null })).text).toBe("a.fake — no symbols");
  });

  test("no documentSymbol capability", async () => {
    const res = await run({});
    expect(res.isError).toBe(true);
    expect(res.text).toBe("this language server has no outline support; read the file");
  });
});

describe("tsOutlineExports", () => {
  const exp = (text: string) => tsOutlineExports(text.split("\n"));

  test("declarations with export, lists over lines with aliases, default by name", () => {
    const e = exp(
      [
        "export const a = 1;",
        "export default async function d() {}",
        "export declare abstract class K {}",
        "export type { T } from './t';",
        "const b = 2;",
        "export {",
        "  parse,",
        "  format as fmt,",
        "  b as default,",
        "};",
        "export default Store;",
        "export const { x, y } = obj;",
      ].join("\n"),
    );
    expect([...e.declared]).toEqual([
      [0, false],
      [1, true],
      [2, false],
      [11, false],
    ]);
    expect(e.named).toEqual([
      { name: "parse", line: 5 },
      { name: "format", alias: "fmt", line: 5 },
      { name: "b", isDefault: true, line: 5 },
      { name: "Store", isDefault: true, line: 10 },
    ]);
    expect(e.reexports).toEqual([{ line: 3, endLine: 3, text: "type { T } from './t'" }]);
    expect([...e.statementLines]).toEqual([3, 5, 6, 7, 8, 9, 10]);
  });

  test("re-exports: star, star as, a list over lines, `from` on the next line", () => {
    const e = exp(
      [
        'export * from "./a";',
        'export * as ns from "./b";',
        "export {",
        "  one,",
        "  two as three,",
        '} from "./c";',
        "export { four }",
        '  from "./d";',
      ].join("\n"),
    );
    expect(e.reexports.map((r) => [r.line, r.endLine, r.text])).toEqual([
      [0, 0, '* from "./a"'],
      [1, 1, '* as ns from "./b"'],
      [2, 5, '{ one, two as three } from "./c"'],
      [6, 7, '{ four } from "./d"'],
    ]);
    expect(e.named).toEqual([]);
  });

  test("a name that starts with a keyword is a default by name, not a declaration", () => {
    const e = exp("const typeDefs = 1;\nexport default typeDefs;");
    expect(e.declared.size).toBe(0);
    expect(e.named).toEqual([{ name: "typeDefs", isDefault: true, line: 1 }]);
  });

  test("anonymous and expression defaults are named `default`, with the text to show", () => {
    const e = exp(
      "export default function () {}\nexport default class {}\nexport default defineConfig({",
    );
    expect(e.named).toEqual([
      { name: "default", isDefault: true, line: 0, text: "default function () {}" },
      { name: "default", isDefault: true, line: 1, text: "default class {}" },
      { name: "default", isDefault: true, line: 2, text: "default defineConfig({" },
    ]);
  });

  test("lines in block comments and template strings are not export data", () => {
    const e = exp(
      [
        "/*",
        "export const inComment = 1;",
        "*/",
        "const src = `",
        'export * from "./x";',
        "export { hidden };",
        "${`export const nested = 1;`}",
        "export const stillInside = 1;",
        "`;",
        'const s = "`"; // `',
        "export const real = 1;",
      ].join("\n"),
    );
    expect([...e.declared]).toEqual([[10, false]]);
    expect(e.named).toEqual([]);
    expect(e.reexports).toEqual([]);
  });

  test("CommonJS is not export data; a file with only CommonJS exports says so", () => {
    const e = exp("function run() {}\nmodule.exports = { run };\nexports.x = 1;");
    expect(e.declared.size + e.named.length + e.reexports.length).toBe(0);
    expect(e.unread).toBe("CommonJS exports are not read");
    expect(exp("export const a = 1;\nexports.x = 1;").unread).toBeUndefined();
  });
});
