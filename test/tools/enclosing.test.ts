import { describe, expect, test } from "bun:test";
import { enclosingNamer, type RawSymbol, symbolAt } from "../../src/tools/enclosing";
import { toNodes } from "../../src/tools/outline";

const range = (a: number, b: number, ca = 0, cb = 1) => ({
  start: { line: a, character: ca },
  end: { line: b, character: cb },
});

/** A DocumentSymbol: name on line `at`, range lines a-b (0-based). */
const sym = (
  name: string,
  kind: number,
  at: number,
  a: number,
  b: number,
  children: RawSymbol[] = [],
): RawSymbol => ({
  name,
  kind,
  range: range(a, b),
  selectionRange: range(at, at, 4, 4 + name.length),
  children: children as never,
});

const LINES = Array.from({ length: 40 }, () => "x");
const namer = (raw: RawSymbol[]) => enclosingNamer(toNodes(raw, LINES, undefined));

describe("enclosingNamer", () => {
  const raw = [
    sym("Context", 5, 0, 0, 9, [sym("invoke", 6, 2, 2, 4), sym("run", 6, 5, 5, 8)]),
    sym("Command", 5, 10, 10, 15, [sym("invoke", 6, 11, 11, 14)]),
    sym("main", 12, 20, 20, 25, [sym("local", 13, 21, 21, 21)]),
  ];

  test("deepest node; a repeated name is qualified; a unique one is not", () => {
    const at = namer(raw);
    expect(at(3)).toBe("Context.invoke");
    expect(at(12)).toBe("Command.invoke");
    expect(at(6)).toBe("run");
    expect(at(1)).toBe("Context");
    // Locals of a function are not outline nodes.
    expect(at(22)).toBe("main");
  });

  test("outside every symbol: no name", () => {
    expect(namer(raw)(30)).toBeUndefined();
    expect(namer(raw)(17)).toBeUndefined();
  });

  test("a const arrow with an inner function of the same name", () => {
    const at = namer([sym("basicAuth", 14, 0, 0, 10, [sym("basicAuth", 12, 3, 3, 9)])]);
    expect(at(1)).toBe("basicAuth");
    expect(at(5)).toBe("basicAuth.basicAuth");
  });

  test("a callback name is skipped for the next node up", () => {
    const at = namer([
      sym("describe('x') callback", 12, 0, 0, 5),
      sym("suite", 2, 10, 10, 20, [sym("it('y') callback", 12, 11, 11, 15)]),
    ]);
    expect(at(2)).toBeUndefined();
    expect(at(12)).toBe("suite");
  });

  test("overlapping siblings: a method wins over an attribute set inside it", () => {
    const at = namer([
      sym("Square", 5, 0, 0, 10, [sym("__init__", 6, 1, 1, 3), sym("side", 13, 2, 2, 2)]),
    ]);
    expect(at(3)).toBe("__init__");
  });

  test("a name with parameter types is cut to the identifier", () => {
    const at = namer([
      sym("Main", 5, 0, 0, 20, [
        sym("total(List<Shape>)", 6, 1, 1, 5),
        sym("Main(String)", 9, 6, 6, 8),
        sym("it('x')", 12, 9, 9, 10),
      ]),
    ]);
    expect(at(2)).toBe("total");
    expect(at(7)).toBe("Main.Main");
    expect(at(10)).toBe("Main");
  });

  test("a flat answer: the smallest range that holds the line", () => {
    const info = (name: string, a: number, b: number, containerName?: string): RawSymbol => ({
      name,
      kind: 6,
      location: { range: range(a, b) },
      ...(containerName ? { containerName } : {}),
    });
    const at = namer([info("App", 0, 10), info("start", 2, 4, "App"), info("helper", 12, 14)]);
    expect(at(3)).toBe("App.start");
    expect(at(8)).toBe("App");
    expect(at(13)).toBe("helper");
  });
});

describe("symbolAt", () => {
  const raw = [
    sym("Box", 5, 0, 0, 20, [sym("grow", 6, 3, 2, 8, [sym("tmp", 13, 4, 4, 4)])]),
    sym("late", 12, 22, 22, 30, [sym("x", 13, 23, 23, 23)]),
  ];

  test("the deepest symbol whose name holds the position, any depth", () => {
    expect(symbolAt(raw, { line: 3, character: 5 })).toEqual({
      range: range(2, 8),
      members: false,
    });
    expect(symbolAt(raw, { line: 4, character: 4 })?.range).toEqual(range(4, 4));
  });

  test("members: a class with children has them, a function with locals not", () => {
    expect(symbolAt(raw, { line: 0, character: 4 })?.members).toBe(true);
    expect(symbolAt(raw, { line: 22, character: 4 })?.members).toBe(false);
  });

  test("no name at the position: none", () => {
    expect(symbolAt(raw, { line: 5, character: 0 })).toBeUndefined();
  });

  test("a one-line overload signature gives the largest same-name sibling", () => {
    const over = [
      sym("pick", 12, 0, 0, 0),
      sym("pick", 12, 1, 1, 1),
      sym("pick", 12, 2, 2, 5),
      sym("other", 12, 6, 6, 9),
    ];
    // `at` names the implementation, so a header can point at the lines it shows.
    expect(symbolAt(over, { line: 0, character: 5 })).toEqual({
      range: range(2, 5),
      members: false,
      at: { line: 2, character: 4 },
      name: "pick",
    });
    // A multi-line symbol keeps its own range, and has no `at`.
    const props = [sym("x", 6, 0, 0, 2), sym("x", 6, 3, 3, 8)];
    expect(symbolAt(props, { line: 0, character: 4 })).toEqual({
      range: range(0, 2),
      members: false,
    });
  });

  test("a flat answer: the smallest range", () => {
    const flat: RawSymbol[] = [
      { name: "A", kind: 5, location: { range: range(0, 10) } },
      { name: "m", kind: 6, containerName: "A", location: { range: range(2, 4, 0, 9) } },
    ];
    expect(symbolAt(flat, { line: 2, character: 2 })?.range).toEqual(range(2, 4, 0, 9));
  });
});
