// The symbol around a line, from outline nodes, and its text: pure, no language server.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { enclosingSymbol } from "../../src/shell/at";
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

describe("formatAt", () => {
  test("header with the symbol around it; a long body is cut like def's", () => {
    const lines = Array.from({ length: 70 }, (_, i) => `  line ${i + 1}`);
    golden(
      "at-format",
      formatAt({
        file: "src/a.ts",
        lines: [12, 40],
        symbol: { label: "class", name: "Store", startLine: 1, endLine: 70 },
        body: { startLine: 1, endLine: 70, lines, members: true },
      }) +
        formatAt({
          file: "src/a.ts",
          lines: [3],
          symbol: { label: "constructor", name: "constructor", startLine: 3, endLine: 5 },
          parent: { label: "class", name: "Store", startLine: 1, endLine: 70 },
          nameLine: "  constructor(readonly raw: string) {",
        }),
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
