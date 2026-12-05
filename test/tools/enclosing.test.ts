import { describe, expect, test } from "bun:test";
import type { ToolContext } from "../../src/core/tool-core";
import type { ServerHandle } from "../../src/lsp/server-handle";
import { tsOutlineLabel } from "../../src/providers/ts/outline";
import { enclosingNamer, pickBody, type RawSymbol, symbolAt } from "../../src/tools/enclosing";
import { LABEL_LINE_CHARS, labelLine, labelLines, toNodes } from "../../src/tools/outline";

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

describe("pickBody", () => {
  // Two overload signatures and the implementation, each listed as a symbol.
  const text = "f1\nf2\nf3 {\n  x\n}\n";
  const raw = [sym("f", 12, 0, 0, 0), sym("f", 12, 1, 1, 1), sym("f", 12, 2, 2, 4)];
  const handle = {
    root: "/w",
    caps: { documentSymbol: true },
    provider: { languageIdFor: (p: string) => (p.endsWith(".x") ? "x" : undefined) },
    borrow: async () => ({ doc: { text }, release: async () => {} }),
    request: async () => raw,
  } as unknown as ServerHandle;
  const ctx = {
    signal: new AbortController().signal,
    toFileUri: (p: string) => `file://${p}`,
  } as unknown as ToolContext;
  const at = (line: number) => ({ path: "/w/a.x", line, column: 5 });

  test("a signature target gives way to the implementation, named by its place", async () => {
    const pick = await pickBody(ctx, handle, [at(1)]);
    expect(pick.index).toBe(0);
    if (pick.index === undefined) throw new Error("no body");
    expect([pick.body.startLine, pick.body.endLine]).toEqual([3, 5]);
    expect(pick.place).toMatchObject({ line: 3, column: 5 });
  });

  test("with the implementation among the targets, it gets the body, not the signature", async () => {
    const pick = await pickBody(ctx, handle, [at(1), at(3)]);
    expect(pick.index).toBe(1);
  });

  test("a workspace file of another language is not library source", async () => {
    expect(await pickBody(ctx, handle, [{ path: "/w/data.json", line: 1, column: 1 }])).toEqual({
      none: "symbol",
    });
    expect(await pickBody(ctx, handle, [{ path: "/lib/x.x", line: 1, column: 1 }])).toEqual({
      none: "library",
    });
  });
});

describe("enclosingNamer with a multi-line const arrow", () => {
  test("a local const inside it is not the enclosing name", () => {
    const lines = [
      "export const setMetric: SetMetric = (",
      "  c: Context,",
      ") => {",
      "  const metrics = c.get('metric')",
      "}",
    ];
    const raw = [sym("setMetric", 14, 0, 0, 4, [sym("metrics", 14, 3, 3, 3)])];
    const label = (l: { name: string; line: string; index: number; lines: readonly string[] }) =>
      l.name === "setMetric" ? tsOutlineLabel({ kind: 14, ...l }) : undefined;
    const at = enclosingNamer(toNodes(raw, lines, { outlineLabel: label }));
    expect(at(4)).toBe("setMetric");
  });
});

describe("toNodes: a value around one function on its line", () => {
  const inner = (line: number) =>
    sym("wrap() callback", 12, line, line, 8, [sym("onClick", 12, 3, 3, 4), sym("n", 13, 5, 5, 5)]);

  test("the function's kept symbols move one level up", () => {
    const [x] = toNodes([sym("X", 13, 1, 1, 8, [inner(1)])], LINES, undefined);
    expect(x?.children.map((c) => `${c.line} ${c.label} ${c.name}`)).toEqual([
      "4 function onClick",
    ]);
  });

  test("a function on another line, or two children, stay as they are", () => {
    const [x] = toNodes([sym("X", 13, 1, 1, 8, [inner(2)])], LINES, undefined);
    expect(x?.children.map((c) => c.name)).toEqual(["wrap() callback"]);
    const [y] = toNodes(
      [sym("Y", 13, 1, 1, 8, [inner(1), sym("z", 13, 7, 7, 7)])],
      LINES,
      undefined,
    );
    expect(y?.children.map((c) => c.name)).toEqual(["wrap() callback", "z"]);
  });

  test("a named function of another name, and every symbol for `at`, stay as they are", () => {
    const named = sym("validate", 12, 1, 1, 8, [sym("check", 12, 3, 3, 4)]);
    const [x] = toNodes([sym("X", 13, 1, 1, 8, [named])], LINES, undefined);
    expect(x?.children.map((c) => c.name)).toEqual(["validate"]);
    const [y] = toNodes([sym("Y", 13, 1, 1, 8, [inner(1)])], LINES, undefined, true);
    expect(y?.children.map((c) => c.name)).toEqual(["wrap() callback"]);
  });
});

describe("enclosingNamer in a body", () => {
  test("a kept local does not name a use; the function around it does", () => {
    const raw = [sym("List", 12, 0, 0, 10, [sym("query", 13, 1, 1, 2), sym("onKey", 12, 3, 3, 5)])];
    const at = enclosingNamer(toNodes(raw, LINES, { outlineLocal: () => true }));
    expect(at(2)).toBe("List");
    expect(at(4)).toBe("onKey");
  });
});

describe("toNodes on a very long line", () => {
  test("the label rules see at most LABEL_LINE_CHARS of any line, the name in it", () => {
    // A one-line bundle: 300k characters, symbols spread over it.
    const unit = "function f(a){return a};";
    const line = unit.repeat(12_500);
    const lines = [line, "short", line];
    const seen: { line: string; longest: number; name: string }[] = [];
    const raw = Array.from({ length: 50 }, (_, i) => {
      const column = i * unit.length * 250 + "function ".length;
      return {
        name: "f",
        kind: 12,
        range: { start: { line: 0, character: column }, end: { line: 0, character: column + 1 } },
        selectionRange: {
          start: { line: 0, character: column },
          end: { line: 0, character: column + 1 },
        },
      };
    });
    toNodes(raw, lines, {
      outlineLabel: (s) => {
        seen.push({
          line: s.line,
          longest: Math.max(...s.lines.map((l) => l.length)),
          name: s.name,
        });
        return undefined;
      },
    });
    expect(seen).toHaveLength(50);
    for (const s of seen) {
      expect(s.line.length).toBeLessThanOrEqual(LABEL_LINE_CHARS);
      expect(s.longest).toBeLessThanOrEqual(LABEL_LINE_CHARS);
      expect(s.line).toContain("function f(a)");
    }
  });

  test("a line up to LABEL_LINE_CHARS is seen whole", () => {
    const line = `export const handler = async (req) => ${"x".repeat(LABEL_LINE_CHARS - 50)}`.slice(
      0,
      LABEL_LINE_CHARS,
    );
    expect(labelLine(line, 13)).toBe(line);
    expect(labelLines([line])).toEqual([line]);
  });

  test("the window holds the name at both ends of a long line", () => {
    const line = `const a = 1; ${"x".repeat(5000)} const z = 2;`;
    expect(labelLine(line, 6).startsWith("const a = 1;")).toBe(true);
    expect(labelLine(line, line.length - 6).endsWith("const z = 2;")).toBe(true);
    expect(labelLine(line, 6)).toHaveLength(LABEL_LINE_CHARS);
    expect(labelLine(line, line.length - 6).length).toBeLessThanOrEqual(LABEL_LINE_CHARS);
  });
});

describe("labelLine: a cut inside a word", () => {
  test("moves to the word's end, so the cut part does not start the window", () => {
    // The window starts at LABEL_LINE_CHARS / 2 before the name: inside `xconst`.
    const half = LABEL_LINE_CHARS / 2;
    const head = `${"y".repeat(half - 1)}x`;
    const pattern = `const { ${"b".repeat(half - "const { ".length - 1)},f } = g;`;
    const line = `${head}${pattern}${"y".repeat(LABEL_LINE_CHARS)}`;
    const column = line.indexOf(",f }") + 1;
    expect(column - half).toBe(head.length);
    const window = labelLine(line, column);
    expect(window.startsWith("const")).toBe(false);
    expect(window.startsWith("{ ")).toBe(true);
  });
});
