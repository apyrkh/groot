import { describe, expect, test } from "bun:test";
import { tsRelativePaths } from "../../src/providers/ts/module-paths";

/** The first of `files` that the one string of `line` in /w/src/a.test.ts leads to. */
const leads = (line: string, ...files: string[]) =>
  tsRelativePaths(line, "/w/src/a.test.ts")[0]?.targets.find((t) => files.includes(t));

describe("relative module paths in strings", () => {
  test("no extension, the extension, .js for .ts, a folder", () => {
    for (const path of ["./math", "./math.ts", "./math.js", "../src/math"])
      expect(leads(`vi.mock("${path}")`, "/w/src/math.ts")).toBe("/w/src/math.ts");
    expect(leads('x("./view.jsx")', "/w/src/view.tsx")).toBe("/w/src/view.tsx");
    expect(leads('x("./m.mjs")', "/w/src/m.mts")).toBe("/w/src/m.mts");
    expect(leads("x('./util')", "/w/src/util/index.ts")).toBe("/w/src/util/index.ts");
    expect(leads("x(`../`)", "/w/index.ts")).toBe("/w/index.ts");
    expect(leads('x("./a.config")', "/w/src/a.config.ts")).toBe("/w/src/a.config.ts");
  });

  test("a file before a folder; `./x/` is a folder only; .ts before .js", () => {
    const both = ["/w/src/util/index.ts", "/w/src/util.ts"];
    expect(leads('x("./util")', ...both)).toBe("/w/src/util.ts");
    expect(leads('x("./util/")', ...both)).toBe("/w/src/util/index.ts");
    expect(leads('x("./m.js")', "/w/src/m.js", "/w/src/m.ts")).toBe("/w/src/m.ts");
  });

  test("another file, another folder, a package, no string", () => {
    expect(leads('x("./math2")', "/w/src/math.ts")).toBeUndefined();
    expect(leads('x("./sub/math")', "/w/src/math.ts")).toBeUndefined();
    expect(tsRelativePaths('x("math"); // ./math', "/w/src/a.ts")).toEqual([]);
  });

  test("the place is the text between the quotes", () => {
    expect(tsRelativePaths('f("./a", "./b")', "/w/x.ts").map((p) => [p.start, p.end])).toEqual([
      [3, 6],
      [10, 13],
    ]);
  });
});
