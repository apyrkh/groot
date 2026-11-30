import { describe, expect, test } from "bun:test";
import { configGlob, parseJsonc } from "../../src/providers/config-files";

describe("parseJsonc", () => {
  test("keeps // inside strings, drops comments and trailing commas", () => {
    expect(parseJsonc(`{ "a": "http://x", /* c */ "b": [1, 2,], // d\n }`)).toEqual({
      a: "http://x",
      b: [1, 2],
    });
    expect(parseJsonc(`{ "exclude": ["a,]", "b",  // c\n ], }`)).toEqual({ exclude: ["a,]", "b"] });
  });
});

describe("configGlob", () => {
  const m = (base: string, entry: string, path: string) =>
    configGlob(base, entry)?.test(path) ?? "unreadable";

  test("a plain path names the file or every file under the folder", () => {
    expect(m("", "src", "src/a.py")).toBe(true);
    expect(m("", "src", "src/deep/a.py")).toBe(true);
    expect(m("", "src", "srcx/a.py")).toBe(false);
    expect(m("", "./tests/typing/", "tests/typing/t.py")).toBe(true);
    expect(m("", "tests/typing", "tests/test_a.py")).toBe(false);
    expect(m("", "app.py", "app.py")).toBe(true);
    expect(m("", ".", "any/where.py")).toBe(true);
  });

  test("globs: *, ** and ?", () => {
    expect(m("", "src/**/*.ts", "src/a/b/c.ts")).toBe(true);
    expect(m("", "src/**/*.ts", "src/c.ts")).toBe(true);
    expect(m("", "src/**/*.ts", "src/c.js")).toBe(false);
    expect(m("", "src/*.test.ts", "src/a.test.ts")).toBe(true);
    expect(m("", "src/*.test.ts", "src/x/a.test.ts")).toBe(false);
    expect(m("", "**/node_modules", "a/node_modules/x.py")).toBe(true);
    expect(m("", "**/node_modules", "node_modules/x.py")).toBe(true);
    expect(m("", "t?st", "test/a.py")).toBe(true);
    expect(m("", "t?st", "toast/a.py")).toBe(false);
    expect(m("", "**", "a/b.py")).toBe(true);
    expect(m("", "a.b+c", "a.b+c/x.py")).toBe(true);
    expect(m("", "a.b+c", "aXbbc/x.py")).toBe(false);
  });

  test("entries are relative to the config folder, also with ..", () => {
    expect(m("packages/a", "src", "packages/a/src/x.ts")).toBe(true);
    expect(m("packages/a", "src", "src/x.ts")).toBe(false);
    expect(m("packages/a", "../shared", "packages/shared/x.ts")).toBe(true);
    expect(m("packages/a", "..\\shared\\", "packages/shared/x.ts")).toBe(true);
  });

  test("review: a wildcard last part of a tsconfig include names files only", () => {
    const leaf = (entry: string, path: string) =>
      configGlob("", entry, { wildcardLeafIsFile: true })?.test(path);
    expect(leaf("src/*", "src/a.ts")).toBe(true);
    expect(leaf("src/*", "src/util/x.ts")).toBe(false);
    expect(leaf("src/**/*", "src/util/x.ts")).toBe(true);
    expect(leaf("src", "src/util/x.ts")).toBe(true);
    // Without the option (pyright, exclude lists) the match may be a folder.
    expect(m("", "src/*", "src/util/x.ts")).toBe(true);
  });

  test("review: case-insensitive matching on request", () => {
    expect(configGlob("", "Tests", { ignoreCase: true })?.test("tests/a.ts")).toBe(true);
    expect(configGlob("", "Tests")?.test("tests/a.ts")).toBe(false);
  });

  test("absolute, empty and above-the-root entries cannot be read", () => {
    expect(m("", "/abs/src", "src/a.py")).toBe("unreadable");
    expect(m("", "C:/src", "src/a.py")).toBe("unreadable");
    expect(m("", "", "src/a.py")).toBe("unreadable");
    expect(m("", "../up", "up/a.py")).toBe("unreadable");
    expect(m("a", "*/../../x", "x/a.py")).toBe("unreadable");
  });
});
