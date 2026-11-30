import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pyprojectPaths, pyScopeOf, readPyPaths } from "../../src/providers/py/config";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-pycfg-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
function rootWith(files: Record<string, string>): string {
  const root = join(base, `r${n++}`);
  mkdirSync(root, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
}

describe("pyproject.toml reader", () => {
  test("multi-line arrays, comments and both quote kinds", () => {
    const text = `
[project]
name = "click"  # a comment
dependencies = [
  "colorama; platform_system == 'Windows'",  # ] and [ in a comment
]

[tool.pyright]
pythonVersion = "3.11"
include = [
    "src",
    'tests/typing',  # typing tests
]
exclude = ["vendor", '''gen''']
typeCheckingMode = "basic"

[tool.ruff]
extend-exclude = ["examples/"]
`;
    expect(pyprojectPaths(text)).toEqual({
      include: ["src", "tests/typing"],
      exclude: ["vendor", "gen"],
    });
  });

  test("[tool.basedpyright] wins over [tool.pyright]", () => {
    const text = `[tool.pyright]\ninclude = ["a"]\n\n[tool.basedpyright]\nexclude = ["b"]\n`;
    expect(pyprojectPaths(text)).toEqual({ exclude: ["b"] });
  });

  test("dotted keys and quoted keys, inline tables and other values", () => {
    const text = `[tool]
pyright.include = ["src"]
"other" = { a = 1, b = [1, 2], c = "x]" }
date = 1979-05-27T07:32:00Z
notes = """
[not.a.table]
"""
`;
    expect(pyprojectPaths(text)).toEqual({ include: ["src"] });
  });

  test("review: a multi-line string may end with extra quotes", () => {
    const text = `[project]\ndescription = """Says "hi"""""\n\n[tool.pyright]\ninclude = ["src"]\n`;
    expect(pyprojectPaths(text)).toEqual({ include: ["src"] });
  });

  test("review: the pyright engine reads only [tool.pyright]", () => {
    const text = `[tool.basedpyright]\ninclude = ["src", "tests"]\n\n[tool.pyright]\ninclude = ["src"]\n`;
    expect(pyprojectPaths(text)).toEqual({ include: ["src", "tests"] });
    expect(pyprojectPaths(text, "pyright")).toEqual({ include: ["src"] });
  });

  test("a missing table, an empty table, a broken file, a list of other values", () => {
    expect(pyprojectPaths(`[project]\nname = "x"\n`)).toBeUndefined();
    expect(pyprojectPaths(`[tool.pyright]\ntypeCheckingMode = "strict"\n`)).toEqual({});
    expect(pyprojectPaths(`[tool.pyright]\ninclude = ["src"\n`)).toBeUndefined();
    expect(pyprojectPaths(`[tool.pyright\ninclude = ["src"]\n`)).toBeUndefined();
    expect(pyprojectPaths(`[tool.pyright]\ninclude = "src"\n`)).toBeUndefined();
    expect(pyprojectPaths(`[tool.pyright]\ninclude = [1]\n`)).toBeUndefined();
  });
});

describe("root config of the server", () => {
  test("pyrightconfig.json wins over pyproject.toml, and is JSON with comments", async () => {
    const root = rootWith({
      "pyrightconfig.json": `{ "include": ["lib"], // c\n "exclude": ["lib/gen",], }`,
      "pyproject.toml": `[tool.pyright]\ninclude = ["src"]\n`,
    });
    expect(await readPyPaths(runtime, root)).toEqual({ include: ["lib"], exclude: ["lib/gen"] });
  });

  test("a broken pyrightconfig.json marks no file; no config at all neither", async () => {
    const broken = rootWith({
      "pyrightconfig.json": `{ "include": [`,
      "pyproject.toml": `[tool.pyright]\ninclude = ["src"]\n`,
    });
    expect(await readPyPaths(runtime, broken)).toBeUndefined();
    expect(await readPyPaths(runtime, rootWith({}))).toBeUndefined();
    const toml = rootWith({ "pyproject.toml": `[tool.pyright]\ninclude = ["src"]\n` });
    expect(await readPyPaths(runtime, toml)).toEqual({ include: ["src"] });
  });
});

describe("Python file scope", () => {
  const scope = pyScopeOf({ include: ["src", "tests/typing"], exclude: ["legacy", "**/gen_*.py"] });

  test("files the server does not load are isolated: outside include, in exclude, dot folders", () => {
    expect(scope("src/pkg/core.py")).toBeUndefined();
    expect(scope("tests/typing/t.py")).toBeUndefined();
    expect(scope("tests/test_use.py")).toBe("isolated");
    expect(scope("conftest.py")).toBe("isolated");
    expect(scope("legacy/old.py")).toBe("isolated");
    expect(scope("src/pkg/gen_api.py")).toBe("isolated");
    expect(scope("src/.hidden/x.py")).toBe("isolated");
    expect(scope(".ci/check.py")).toBe("isolated");
  });

  test("exclude alone: only matched files and dot folders", () => {
    const only = pyScopeOf({ exclude: ["legacy"] });
    expect(only("tests/test_use.py")).toBeUndefined();
    expect(only("legacy/old.py")).toBe("isolated");
    expect(only(".ci/check.py")).toBe("isolated");
  });

  test("no config, no lists, or an entry that cannot be read: only dot folders are marked", () => {
    for (const paths of [
      undefined,
      {},
      { include: ["/abs"] },
      { include: ["src"], exclude: ["../x"] },
    ]) {
      const s = pyScopeOf(paths);
      expect(s("tests/test_use.py")).toBeUndefined();
      // review: the servers leave dot folders out also with no config.
      expect(s(".github/x.py")).toBe("isolated");
    }
  });

  test("review: an empty include means the whole root", () => {
    const s = pyScopeOf({ include: [] });
    expect(s("tests/test_use.py")).toBeUndefined();
    expect(s("src/a.py")).toBeUndefined();
  });

  test("review: pyright adds the dot-folder default only when no exclude is set", () => {
    expect(pyScopeOf({ exclude: ["legacy"] }, { engineId: "pyright" })(".ci/x.py")).toBeUndefined();
    expect(pyScopeOf({ include: ["src"] }, { engineId: "pyright" })(".ci/x.py")).toBe("isolated");
    expect(pyScopeOf({ exclude: ["legacy"] }, { engineId: "basedpyright" })(".ci/x.py")).toBe(
      "isolated",
    );
  });

  test("review: case-insensitive paths on request", () => {
    expect(pyScopeOf({ include: ["Src"] }, { ignoreCase: true })("src/a.py")).toBeUndefined();
    expect(pyScopeOf({ include: ["Src"] })("src/a.py")).toBe("isolated");
  });
});
