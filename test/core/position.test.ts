import { describe, expect, test } from "bun:test";
import { resolvePosition, splitLines } from "../../src/core/position";

function ok(text: string, input: Parameters<typeof resolvePosition>[1]) {
  const r = resolvePosition(text, input);
  if (!r.ok) throw new Error(r.error);
  return r;
}
function err(text: string, input: Parameters<typeof resolvePosition>[1]): string {
  const r = resolvePosition(text, input);
  if (r.ok) throw new Error("expected an error");
  return r.error;
}

describe("symbol on the given line", () => {
  test("finds the symbol, 0-based LSP coordinates", () => {
    const r = ok("a\nexport function parseConfig() {}\n", { line: 2, symbol: "parseConfig" });
    expect(r).toMatchObject({ line: 2, lspLine: 1, character: 16, column: 17, notes: [] });
  });

  test("whole identifier only", () => {
    const r = ok("const fooBar = foo(1)", { line: 1, symbol: "foo" });
    expect(r.character).toBe(15);
    expect(r.notes).toEqual([]);
  });

  test("$ and _ belong to identifiers", () => {
    const r = ok("a$b = $a + a_ + a", { line: 1, symbol: "a" });
    expect(r.character).toBe(16);
  });

  test("symbol that starts with a non-identifier char", () => {
    const r = ok("this.#priv = #priv", { line: 1, symbol: "#priv" });
    expect(r.character).toBe(5);
    expect(r.notes).toEqual(["(1 more on line: cols 14)"]);
  });
});

describe("drifted lines", () => {
  const text = ["x", "x", "x", "x", "target()", "x", "x", "x", "x"].join("\n");

  test("symbol 2 lines below", () => {
    const r = ok(text, { line: 3, symbol: "target" });
    expect(r.line).toBe(5);
    expect(r.notes).toEqual(["(resolved at line 5)"]);
  });

  test("symbol 3 lines above", () => {
    const r = ok(text, { line: 8, symbol: "target" });
    expect(r.line).toBe(5);
  });

  test("4 lines away is an error with the given line's text", () => {
    const msg = err(text, { line: 9, symbol: "target" });
    expect(msg).toContain('symbol "target" not found on line 9');
    expect(msg).toContain("Line 9: x");
    expect(msg).toContain("lsp_workspace_symbol");
  });

  test("nearest line wins, later line wins a tie", () => {
    const t = "f()\nx\nx\nf()\nx\nf()";
    expect(ok(t, { line: 2, symbol: "f" }).line).toBe(1); // 1 above, 2 below
    expect(ok("f()\nx\nf()", { line: 2, symbol: "f" }).line).toBe(3);
  });

  test("the given line wins over nearby lines", () => {
    expect(ok("f()\nf()\nf()", { line: 2, symbol: "f" }).notes).toEqual([]);
  });

  test("window is cut at the file edges", () => {
    expect(ok("f()\nx", { line: 2, symbol: "f" }).line).toBe(1);
  });
});

describe("several matches on a line", () => {
  const line = "foo(foo, foo.foo)";

  test("first match plus a note with the other columns", () => {
    const r = ok(line, { line: 1, symbol: "foo" });
    expect(r.column).toBe(1);
    expect(r.notes).toEqual(["(3 more on line: cols 5, 10, 14)"]);
  });

  test("occurrence picks one and adds no note", () => {
    const r = ok(line, { line: 1, symbol: "foo", occurrence: 3 });
    expect(r.column).toBe(10);
    expect(r.notes).toEqual([]);
  });

  test("occurrence too large", () => {
    const msg = err(line, { line: 1, symbol: "foo", occurrence: 5 });
    expect(msg).toContain("occurrence 5 requested");
    expect(msg).toContain("4 matches");
  });

  test("notes combine with a drifted line", () => {
    const r = ok("x\nfoo foo", { line: 1, symbol: "foo" });
    expect(r.notes).toEqual(["(resolved at line 2)", "(1 more on line: cols 5)"]);
  });
});

describe("column wins", () => {
  test("column is used, symbol ignored", () => {
    const r = ok("abc def", { line: 1, symbol: "nothere", column: 5 });
    expect(r).toMatchObject({ character: 4, column: 5, notes: [] });
  });

  test("column after the last char is allowed, beyond is not", () => {
    expect(ok("abc", { line: 1, column: 4 }).character).toBe(3);
    expect(err("abc", { line: 1, column: 5 })).toContain("column 5 is out of range");
  });
});

describe("errors", () => {
  test("not found shows the line text, trimmed and cut", () => {
    const long = `    ${"y".repeat(200)}`;
    const msg = err(long, { line: 1, symbol: "nope" });
    expect(msg).toContain('"nope"');
    expect(msg).toContain(`${"y".repeat(120)}…`);
    expect(msg).not.toContain("    y");
  });

  test("line out of range gives the line count", () => {
    expect(err("a\nb", { line: 50, symbol: "a" })).toBe(
      "line 50 is out of range (file has 2 lines)",
    );
    expect(err("a", { line: 0, symbol: "a" })).toContain("out of range");
  });

  test("symbol is required without column", () => {
    expect(err("a", { line: 1 })).toContain("symbol is required");
    expect(err("a", { line: 1, symbol: "" })).toContain("symbol is required");
  });

  test("a fractional number is a clear error", () => {
    expect(resolvePosition("a\nb", { line: 1.5, symbol: "a" })).toEqual({
      ok: false,
      error: "line must be a whole number, got 1.5",
    });
  });

  test("bad occurrence", () => {
    expect(err("a", { line: 1, symbol: "a", occurrence: 0 })).toContain("occurrence");
  });
});

describe("non-ASCII lines", () => {
  test("offsets count UTF-16 units: an emoji is 2", () => {
    const r = ok("const s = '😀'; foo()", { line: 1, symbol: "foo" });
    expect(r.character).toBe("const s = '😀'; ".length);
    expect(r.character).toBe(16);
  });

  test("CJK (1 unit each) and accents", () => {
    const r = ok('const naïve = "日本語"; run()', { line: 1, symbol: "run" });
    expect(r.character).toBe('const naïve = "日本語"; '.length);
  });

  test("a combining mark is part of the identifier, as in the engine", () => {
    // "e" + U+0301 is one identifier: a bare "e" must not match inside it.
    expect(ok("e\u0301 e", { line: 1, symbol: "e" }).character).toBe(3);
    expect(ok("e\u0301 e", { line: 1, symbol: "e\u0301" }).character).toBe(0);
  });

  test("a non-ASCII symbol with boundaries", () => {
    const r = ok("café cafés café", { line: 1, symbol: "café" });
    expect(r.character).toBe(0);
    expect(r.notes).toEqual(["(1 more on line: cols 12)"]);
    expect(ok("naïveté x", { line: 1, symbol: "x" }).character).toBe(8);
  });

  test("a letter outside the BMP next to the symbol is a boundary violation", () => {
    // U+1D41A is a mathematical bold letter (\p{L}) written as a surrogate pair.
    const r = ok("\u{1D41A}foo foo", { line: 1, symbol: "foo" });
    expect(r.character).toBe(6);
  });

  test("column is UTF-16 based, too", () => {
    expect(ok("😀x", { line: 1, symbol: "x" }).column).toBe(3);
  });
});

describe("CRLF and BOM", () => {
  test("CRLF: line index and offset ignore the \\r", () => {
    const r = ok("a\r\nb\r\n  foo\r\n", { line: 3, symbol: "foo" });
    expect(r).toMatchObject({ lspLine: 2, character: 2, lineText: "  foo" });
  });

  test("lone CR counts as a line break", () => {
    expect(splitLines("a\rb\nc\r\nd")).toEqual(["a", "b", "c", "d"]);
  });

  test("BOM does not shift line 1", () => {
    const r = ok("﻿foo()", { line: 1, symbol: "foo" });
    expect(r.character).toBe(0);
    expect(r.lineText).toBe("foo()");
  });

  test("a file with a trailing newline has an empty last line", () => {
    expect(err("a\n", { line: 3, symbol: "a" })).toContain("file has 2 lines");
  });
});
