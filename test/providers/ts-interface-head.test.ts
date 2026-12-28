import { describe, expect, test } from "bun:test";
import { tsInterfaceHead } from "../../src/providers/ts/outline";

/** The head, with the text from its body's `{` in place of the position. */
const head = (src: string, name: string) => {
  const lines = src.split("\n");
  const found = tsInterfaceHead(lines, 1, name);
  if (!found) return undefined;
  const { body, ...rest } = found;
  expect(lines[body.line]?.slice(body.character)).toStartWith("{");
  return { bodyLine: body.line + 1, ...rest };
};

describe("TS interface head", () => {
  test("inherits: the extends list, over lines, with type parameters", () => {
    expect(
      head("export interface CardProps\n  extends ButtonProps,\n    Themed {\n", "CardProps"),
    ).toEqual({ bodyLine: 3, inherits: "extends ButtonProps, Themed" });
    expect(head("interface Box<T> extends Plain {", "Box")).toEqual({
      bodyLine: 1,
      inherits: "<T> extends Plain",
    });
    expect(head("interface H<K, F = (x: K) => void> extends Base<{ a: K }> {", "H")).toEqual({
      bodyLine: 1,
      inherits: "<K, F = (x: K) => void> extends Base<{ a: K }>",
    });
  });

  test("the body's own `{`, after one in the head", () => {
    expect(tsInterfaceHead(["interface H extends Base<{ a: K }> {"], 1, "H")?.body).toEqual({
      line: 0,
      character: 35,
    });
  });

  test("type parameters alone inherit nothing", () => {
    expect(head("interface Box<T extends object = {}> {", "Box")).toEqual({ bodyLine: 1 });
    expect(head("interface P {", "P")).toEqual({ bodyLine: 1 });
  });

  test("brackets and quotes in strings and comments do not count", () => {
    expect(head('interface Foo<T = "{"> // {\n  extends Bar<{ a: T }> {', "Foo")).toEqual({
      bodyLine: 2,
      inherits: '<T = "{"> extends Bar<{ a: T }>',
    });
  });

  test("the name in a comment before the declaration", () => {
    const src = "/** Foo's (a) */ export interface Foo {\n  a: { x: 1 };\n}";
    expect(head(src, "Foo")).toEqual({ bodyLine: 1 });
    expect(head("/** Foo*/ interface Foo {", "Foo")).toEqual({ bodyLine: 1 });
  });

  test("no body near the name: undefined", () => {
    expect(head(`interface P extends A,${"\n".repeat(20)}{`, "P")).toBeUndefined();
    expect(head("interface Q {", "P")).toBeUndefined();
  });
});
