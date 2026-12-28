import { describe, expect, test } from "bun:test";
import { tsSignatureLines } from "../../src/providers/ts/signature";

const lines = (src: string, max = 10) => tsSignatureLines(src.split("\n"), max);

describe("TS signature lines", () => {
  test("one line: no bracket, or the brackets close on it", () => {
    expect(lines("export const LIMIT = 42;\nnext")).toEqual({ count: 1, open: false });
    expect(lines("function f(a: string): void {\n  return;\n}")).toEqual({ count: 1, open: false });
  });
  test("until the round brackets opened on the lines are closed", () => {
    expect(lines("const f = (\n  a: (x: number) => void,\n): void => {\n  a(1);\n}")).toEqual({
      count: 3,
      open: false,
    });
  });
  test("brackets in strings, templates and comments do not count", () => {
    const src = [
      "function f(",
      '  a = "(",',
      "  b = ')', // (",
      // `$` + `{` apart: a `${` in a plain string is a lint warning.
      "  /* ( */ c = `($" + "{g(1)}`,",
      ") {",
      "}",
    ].join("\n");
    expect(lines(src)).toEqual({ count: 5, open: false });
  });
  test("brackets in regex literals do not count; a division starts none", () => {
    expect(lines("function parse(re = /[(]/, n = 1) {\n  return re;\n}")).toEqual({
      count: 1,
      open: false,
    });
    expect(lines("const half = (a = b / 2, c = '(', d = e / 4) => {\n  a;\n}")).toEqual({
      count: 1,
      open: false,
    });
  });
  test("a block comment that ends on the first line", () => {
    const signature = "export function f(a = b / 2) {\n  return a;\n}";
    expect(lines(`*/ ${signature}`)).toEqual({ count: 1, open: false });
    expect(lines(` * it's */ ${signature}`)).toEqual({ count: 1, open: false });
    expect(lines("function f(re = /a*/,\n  b = 1,\n) {")).toEqual({ count: 3, open: false });
  });
  test("a value over several lines ends the signature at its first line", () => {
    expect(lines("const text = `\n(\n`;")).toEqual({ count: 1, open: false });
  });
  test("still open after the maximum", () => {
    const src = ["f(", ...Array.from({ length: 12 }, () => "  a,"), ")"].join("\n");
    expect(lines(src)).toEqual({ count: 10, open: true });
  });
});
