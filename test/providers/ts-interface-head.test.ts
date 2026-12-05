import { describe, expect, test } from "bun:test";
import { tsInterfaceHead } from "../../src/providers/ts/outline";

const head = (src: string, name: string) => tsInterfaceHead(src.split("\n"), 1, name);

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

  test("type parameters alone inherit nothing", () => {
    expect(head("interface Box<T extends object = {}> {", "Box")).toEqual({ bodyLine: 1 });
    expect(head("interface P {", "P")).toEqual({ bodyLine: 1 });
  });

  test("no body near the name: undefined", () => {
    expect(head(`interface P extends A,${"\n".repeat(20)}{`, "P")).toBeUndefined();
    expect(head("interface Q {", "P")).toBeUndefined();
  });
});
