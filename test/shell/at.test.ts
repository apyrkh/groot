// The symbol around a line, from outline nodes, and its text: pure, no language server.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { atWindows, enclosingSymbol } from "../../src/shell/at";
import { formatAt } from "../../src/shell/format";
import type { OutlineNode } from "../../src/tools/format/outline";
import { expectGoldenIn } from "../tools/golden";

const golden = (name: string, text: string) =>
  expectGoldenIn(join(import.meta.dir, "golden"), name, text);

const node = (
  label: string,
  name: string,
  startLine: number,
  endLine: number,
  children: OutlineNode[] = [],
): OutlineNode => ({ line: startLine, startLine, endLine, label, name, children });

const nameAt = (nodes: OutlineNode[], line: number) => {
  const e = enclosingSymbol(nodes, line);
  return e && `${e.symbol.name}${e.parent ? ` in ${e.parent.name}` : ""}`;
};

describe("enclosingSymbol", () => {
  // As tsgo sends a function that returns an anonymous function with locals and a callback.
  const compose = node("function", "compose", 1, 30, [
    node("function", "<function>", 3, 29, [
      node("let", "index", 4, 4),
      node("function", "dispatch", 6, 28, [
        node("let", "res", 7, 7),
        node("function", "handler() callback", 10, 10),
      ]),
    ]),
  ]);

  test("the smallest named symbol; locals and anonymous functions are skipped", () => {
    expect(nameAt([compose], 7)).toBe("dispatch in compose");
    expect(nameAt([compose], 10)).toBe("handler() callback in dispatch");
    expect(nameAt([compose], 4)).toBe("compose");
    expect(nameAt([compose], 31)).toBeUndefined();
  });

  test("a test in a loop names the test or the function around it, not the loop", () => {
    const loop = node("function", "rows.forEach() callback", 2, 8, [node("test", "it(n)", 3, 5)]);
    expect(nameAt([node("test", 'describe("a")', 1, 9, [loop])], 4)).toBe('it(n) in describe("a")');
    expect(nameAt([node("function", "suite", 1, 9, [loop])], 4)).toBe("it(n) in suite");
    expect(nameAt([loop], 4)).toBe("it(n)");
  });

  test("a field of a class counts; a property of an object literal does not", () => {
    const nodes = [
      node("class", "Store", 1, 10, [node("property", "base", 2, 2), node("method", "add", 4, 9)]),
      node("const", "config", 12, 20, [
        node("property", "port", 13, 13),
        node("method", "start", 14, 16),
      ]),
    ];
    expect(nameAt(nodes, 2)).toBe("base in Store");
    expect(nameAt(nodes, 3)).toBe("Store");
    expect(nameAt(nodes, 13)).toBe("config");
    expect(nameAt(nodes, 15)).toBe("start in config");
  });

  test("overlapping siblings: the smallest range wins", () => {
    const nodes = [node("function", "big", 1, 20), node("function", "small", 5, 6)];
    expect(nameAt(nodes, 5)).toBe("small");
  });
});

describe("atWindows", () => {
  // As the Page fixture: a component on lines 5-246, a handler on 7-9, `columns` on 11-42,
  // a map callback on 46-48, JSX to the end.
  const page = node("function", "Page", 5, 246, [
    node("function", "onSave", 7, 9),
    node("const", "columns", 11, 42, [node("property", "key", 12, 12)]),
    node("function", "items.map() callback", 46, 48),
  ]);

  test("a JSX line: 20 lines each side, and the head", () => {
    expect(atWindows(page, [100])).toEqual([
      [5, 5],
      [80, 120],
    ]);
  });

  test("a line in a long local: the window grows to hold the whole local", () => {
    expect(atWindows(page, [20])).toEqual([[5, 42]]);
  });

  test("a grown window over 80 lines is the inner block alone", () => {
    const big = node("function", "Big", 1, 400, [node("const", "rows", 100, 179)]);
    expect(atWindows(big, [178])).toEqual([
      [1, 1],
      [100, 179],
    ]);
  });

  test("two far lines: two windows; two near lines: merged", () => {
    expect(atWindows(page, [100, 200])).toEqual([
      [5, 5],
      [80, 120],
      [180, 220],
    ]);
    expect(atWindows(page, [100, 130])).toEqual([
      [5, 5],
      [80, 150],
    ]);
  });

  test("near the start the head is inside the window; near the end the window stops at the end", () => {
    expect(atWindows(page, [6])).toEqual([[5, 26]]);
    expect(atWindows(page, [240])).toEqual([
      [5, 5],
      [220, 246],
    ]);
  });

  test("the head runs to the name line, at most 3 lines", () => {
    const decorated = { ...node("class", "Svc", 1, 300), line: 3 };
    expect(atWindows(decorated, [150])[0]).toEqual([1, 3]);
    const far = { ...node("class", "Svc", 1, 300), line: 6 };
    expect(atWindows(far, [150])[0]).toEqual([1, 3]);
  });
});

describe("formatAt", () => {
  test("header with the symbol around it; a long body shows windows with line numbers", () => {
    const lines = Array.from({ length: 90 }, (_, i) => `  line ${i + 1}`);
    golden(
      "at-format",
      formatAt({
        file: "src/a.ts",
        lines: [12, 40],
        symbol: { label: "class", name: "Store", startLine: 1, endLine: 90 },
        body: { startLine: 1, endLine: 90, lines, members: true },
        windows: atWindows(node("class", "Store", 1, 90), [12, 40]),
      }) +
        formatAt({
          file: "src/a.ts",
          lines: [3],
          symbol: { label: "constructor", name: "constructor", startLine: 3, endLine: 5 },
          parent: { label: "class", name: "Store", startLine: 1, endLine: 90 },
          nameLine: "  constructor(readonly raw: string) {",
        }),
    );
  });

  test("windows: numbered lines, gap lines, the last gap says how to ask for another place", () => {
    const lines = Array.from({ length: 200 }, (_, i) => (i === 49 ? "" : `x${i + 1}`));
    const out = formatAt({
      file: "src/a.ts",
      lines: [50],
      symbol: { label: "function", name: "f", startLine: 1, endLine: 200 },
      body: { startLine: 1, endLine: 200, lines, members: false },
      windows: [
        [1, 1],
        [49, 51],
      ],
    });
    expect(out).toBe(
      [
        "src/a.ts:50 → function f (lines 1-200)",
        "  1  x1",
        "  … lines 2-48",
        "  49  x49",
        "  50",
        "  51  x51",
        "  … lines 52-200; another place: groot at src/a.ts:<line>",
        "",
      ].join("\n"),
    );
  });

  test("a symbol named like its kind keeps its name, as in outline; only a constructor drops it", () => {
    const header = (label: string, name: string) =>
      formatAt({
        file: "a.ts",
        lines: [2],
        symbol: { label, name, startLine: 2, endLine: 4 },
        nameLine: "",
      });
    expect(header("method", "method")).toBe("a.ts:2 → method method (lines 2-4)\n");
    expect(header("constructor", "constructor")).toBe("a.ts:2 → constructor (lines 2-4)\n");
  });
});
