import { describe, expect, test } from "bun:test";
import { samePathRewrite } from "../../src/providers/ts/move-edits";

const at = (path: string, oldText: string, newText: string) =>
  samePathRewrite({ path, oldText, newText });

describe("samePathRewrite", () => {
  test("a shorter form of the same path", () => {
    const dep = "/w/node_modules/dep/internal/types.d.mts";
    expect(at(dep, "../../../node_modules/x/index.d.ts.mjs", "../../x/index.d.ts.mjs")).toBe(true);
    expect(at("/w/src/a.ts", "../src/missing.js", "./missing.js")).toBe(true);
    expect(at("/w/src/a.ts", '"../src/missing"', '"./missing"')).toBe(true);
  });

  test("an import of the moved file names another path after the edit", () => {
    expect(at("/w/src/a.ts", "./math", "./lib/math")).toBe(false);
    expect(at("/w/node_modules/dep/t.d.ts", "../../src/math", "../../src/lib/math")).toBe(false);
  });

  test("a folder-only form is not the same path as a file form", () => {
    // Moving src/x/index.ts to src/x.ts: "./x/" no longer resolves, "./x" does.
    expect(at("/w/src/a.ts", "./x/", "./x")).toBe(false);
    expect(at("/w/src/a.ts", "./x", "./x/")).toBe(false);
    expect(at("/w/src/a/b.ts", "..", "../../src")).toBe(false);
    expect(at("/w/src/a/b.ts", "../x/", "./../x/")).toBe(true);
    expect(at("/w/src/a/b.ts", "..", "../../src/")).toBe(true);
  });

  test("not relative, or no change", () => {
    expect(at("/w/src/a.ts", "dep/x", "dep/x")).toBe(false);
    expect(at("/w/src/a.ts", "@/x", "./x")).toBe(false);
    expect(at("/w/src/a.ts", "./x", "./x")).toBe(false);
  });
});
