import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProviderRegistry } from "../../src/core/registry";
import { createLogger } from "../../src/logger";
import { createPyProvider } from "../../src/providers/py";
import { basedpyrightMoveCheck } from "../../src/providers/py/engines";
import { pyImportLine, pyOutlineLabel } from "../../src/providers/py/outline";
import { createTsProvider } from "../../src/providers/ts";
import type { EngineContext, LanguageProvider, OutlineSymbol } from "../../src/providers/types";
import { detectRuntime, type Runtime } from "../../src/runtime";

const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-py-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
function newRoot(): string {
  const root = join(base, `r${n++}`);
  mkdirSync(root, { recursive: true });
  return root;
}

function put(path: string, content = ""): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode: 0o755 });
}

const quiet = createLogger({ ...detectRuntime(), writeStderr: () => {} }, "error");

function ctxFor(root: string, over: Partial<Runtime> = {}): EngineContext {
  const runtime: Runtime = {
    ...detectRuntime(),
    writeStderr: () => {},
    which: async () => undefined,
    ...over,
  };
  return { root, runtime, logger: createLogger(runtime, "error") };
}

async function engines(p: LanguageProvider, root: string, over: Partial<Runtime> = {}) {
  return p.engines(ctxFor(root, over));
}

async function prepared(p: LanguageProvider, root: string, over: Partial<Runtime> = {}) {
  const ctx = ctxFor(root, over);
  const [engine] = await p.engines(ctx);
  if (!engine) throw new Error("no engine");
  return { id: engine.id, setup: await engine.prepare(ctx) };
}

describe("Python provider: files", () => {
  const p = createPyProvider({ logger: quiet });

  test("extensions and language ids", () => {
    expect([...p.extensions].sort()).toEqual([".py", ".pyi"]);
    expect(p.languageIdFor("/a/b.py")).toBe("python");
    expect(p.languageIdFor("/a/b.PYI")).toBe("python");
    expect(p.languageIdFor("/a/b.ts")).toBeUndefined();
    expect(p.languageIdFor("/a/.py")).toBeUndefined();
  });

  test("one project per workspace, venvs and caches are ignored", () => {
    expect(p.projectKey("pkg/a/x.py", () => true)).toBe("");
    expect(p.projectKey("x.py", () => false)).toBe("");
    for (const d of [".venv", "venv", "__pycache__", "node_modules", ".git", "site-packages"])
      expect(p.ignoredDirs).toContain(d);
  });

  test("new names must be identifiers and not keywords", () => {
    expect(p.validateNewName?.("total_2", "total")).toBeUndefined();
    expect(p.validateNewName?.("naïve", "total")).toBeUndefined();
    expect(p.validateNewName?.("2x", "total")).toContain("not a valid identifier");
    expect(p.validateNewName?.("a-b", "total")).toContain("not a valid identifier");
    expect(p.validateNewName?.("class", "total")).toContain("reserved word");
    expect(p.validateNewName?.("None", "total")).toContain("reserved word");
  });
});

describe("Python outline hooks", () => {
  const sym = (
    over: Partial<OutlineSymbol> & Pick<OutlineSymbol, "kind" | "name">,
  ): OutlineSymbol => ({
    line: "",
    lines: [""],
    index: 0,
    ...over,
  });

  test("import lines, also in a parenthesized list", () => {
    const lines = ["import os", "from a import (", "    b,", "    c,", ")", "x = (1,", "     2)"];
    expect([0, 1, 2, 3, 4].map((i) => pyImportLine(lines, i))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(pyImportLine(lines, 5)).toBe(false);
    expect(pyImportLine(lines, 6)).toBe(false);
    expect(pyImportLine(["from . import x"], 0)).toBe(true);
    expect(pyImportLine(["from a import (", "    b,  # see f(x)", "    c,", ")"], 2)).toBe(true);
    expect(pyImportLine(["imported = 1"], 0)).toBe(false);
  });

  test("labels", () => {
    expect(
      pyOutlineLabel(sym({ kind: 13, name: "os", lines: ["import os"], line: "import os" })),
    ).toBe(null);
    expect(pyOutlineLabel(sym({ kind: 6, name: "__init__", parent: "class" }))).toBe("constructor");
    expect(pyOutlineLabel(sym({ kind: 6, name: "area", parent: "class" }))).toBeUndefined();
    expect(pyOutlineLabel(sym({ kind: 13, name: "side", parent: "class" }))).toBe("field");
    expect(pyOutlineLabel(sym({ kind: 14, name: "TAX_RATE" }))).toBe("constant");
    expect(pyOutlineLabel(sym({ kind: 13, name: "TAX_RATE" }))).toBe("constant");
    expect(pyOutlineLabel(sym({ kind: 13, name: "price" }))).toBe("variable");
    expect(pyOutlineLabel(sym({ kind: 12, name: "total" }))).toBeUndefined();
  });
});

describe("Python engines: finding the server", () => {
  const p = createPyProvider({ logger: quiet });

  test("project venv first, then node_modules/.bin, then PATH", async () => {
    const root = newRoot();
    const onPath = join(base, "pathbin/basedpyright-langserver");
    put(onPath);
    const which = async (bin: string) => (bin === "basedpyright-langserver" ? onPath : undefined);
    expect((await prepared(p, root, { which })).setup.command).toBe(onPath);
    // A shell shim (pnpm) is not started itself: the package's script runs under groot's runtime.
    put(join(root, "node_modules/.bin/basedpyright-langserver"), "#!/bin/sh\n");
    put(join(root, "node_modules/.bin/pyright-langserver"), "#!/bin/sh\n");
    expect((await prepared(p, root, { which })).setup.command).toBe(onPath);
    const pkg = join(root, "node_modules/basedpyright");
    put(
      join(pkg, "package.json"),
      JSON.stringify({
        name: "basedpyright",
        bin: {
          "basedpyright-langserver": "./langserver.index.js",
          "pyright-langserver": "./langserver.index.js",
        },
      }),
    );
    put(join(pkg, "langserver.index.js"));
    const fromShim = (await prepared(p, root, { which })).setup;
    expect(fromShim.command).toBe(detectRuntime().execPath);
    expect(fromShim.args).toEqual([join(pkg, "langserver.index.js"), "--stdio"]);
    // The pyright shim of the basedpyright package is not pyright.
    expect((await engines(p, root, { which })).map((e) => e.id)).toEqual(["basedpyright"]);
    put(join(root, "venv/bin/basedpyright-langserver"));
    expect((await prepared(p, root, { which })).setup.command).toBe(
      join(root, "venv/bin/basedpyright-langserver"),
    );
    put(join(root, ".venv/bin/basedpyright-langserver"));
    const { setup } = await prepared(p, root, { which });
    expect(setup.command).toBe(join(root, ".venv/bin/basedpyright-langserver"));
    expect(setup.args).toEqual(["--stdio"]);
    expect(setup.statusDetail).toBe("? (venv)");
  });

  test("basedpyright first, pyright after it; either alone works", async () => {
    const root = newRoot();
    put(join(root, ".venv/bin/pyright-langserver"));
    expect((await engines(p, root)).map((e) => e.id)).toEqual(["pyright"]);
    put(join(root, ".venv/bin/basedpyright-langserver"));
    expect((await engines(p, root)).map((e) => e.id)).toEqual(["basedpyright", "pyright"]);
    const only = createPyProvider({ logger: quiet, engine: "pyright" });
    expect((await engines(only, root)).map((e) => e.id)).toEqual(["pyright"]);
  });

  test("the pyright link of an npm basedpyright install is not pyright", async () => {
    const root = newRoot();
    const pkg = join(root, "node_modules/basedpyright");
    put(join(pkg, "package.json"), JSON.stringify({ name: "basedpyright", version: "1.2.3" }));
    put(join(pkg, "langserver.index.js"));
    const { symlinkSync } = await import("node:fs");
    mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
    for (const name of ["basedpyright-langserver", "pyright-langserver"])
      symlinkSync(join(pkg, "langserver.index.js"), join(root, "node_modules/.bin", name));
    expect((await engines(p, root)).map((e) => e.id)).toEqual(["basedpyright"]);
    const { setup } = await prepared(p, root);
    // An npm script runs under groot's runtime and shows its package version.
    expect(setup.command).toBe(detectRuntime().execPath);
    expect(setup.args).toEqual([join(pkg, "langserver.index.js"), "--stdio"]);
    expect(setup.statusDetail).toBe("1.2.3 (node_modules)");
  });

  test("version of a pip install comes from its dist-info", async () => {
    const root = newRoot();
    put(join(root, ".venv/bin/pyright-langserver"));
    mkdirSync(join(root, ".venv/lib/python3.12/site-packages/pyright-1.1.414.dist-info"), {
      recursive: true,
    });
    expect((await prepared(p, root)).setup.statusDetail).toBe("1.1.414 (venv)");
  });

  test("settings: workspace analysis with search paths, and the venv python when there is one", async () => {
    const root = newRoot();
    put(join(root, ".venv/bin/basedpyright-langserver"));
    const without = (await prepared(p, root)).setup;
    // A sent `analysis` section without `autoSearchPaths` reads as false: `src/` is no import root.
    const analysis = {
      diagnosticMode: "workspace",
      typeCheckingMode: "standard",
      autoSearchPaths: true,
    };
    expect(without.configuration("python")).toEqual({ analysis });
    expect(without.configuration("basedpyright")).toEqual({ analysis });
    expect(without.configuration("unknown")).toBeNull();
    put(join(root, ".venv/bin/python"));
    const withVenv = (await prepared(p, root)).setup;
    expect((withVenv.configuration("python") as { pythonPath: string }).pythonPath).toBe(
      join(root, ".venv/bin/python"),
    );
    expect(withVenv.configuration("python.pythonPath")).toBe(join(root, ".venv/bin/python"));
  });

  test("override: used as is; a missing file is an error", async () => {
    const root = newRoot();
    const bin = join(base, "custom/pyright-langserver");
    put(bin);
    const o = createPyProvider({ logger: quiet, serverPath: bin });
    const first = await prepared(o, root);
    expect(first.id).toBe("pyright");
    expect(first.setup.command).toBe(bin);
    // The pyright alias script of the basedpyright npm package is basedpyright.
    const pkg = join(base, "custom/npm/basedpyright");
    put(join(pkg, "package.json"), JSON.stringify({ name: "basedpyright", version: "1.2.3" }));
    put(join(pkg, "langserver.index.js"));
    const alias = createPyProvider({ logger: quiet, serverPath: join(pkg, "langserver.index.js") });
    const owned = await prepared(alias, root);
    expect(owned.id).toBe("basedpyright");
    expect(owned.setup.configuration("basedpyright.analysis")).toEqual({
      diagnosticMode: "workspace",
      typeCheckingMode: "standard",
      autoSearchPaths: true,
    });
    const gone = createPyProvider({ logger: quiet, serverPath: join(base, "nope") });
    const [engine] = await engines(gone, root);
    await expect(engine?.prepare(ctxFor(root))).rejects.toThrow(
      `GROOT_PY_SERVER_PATH does not exist: ${join(base, "nope")}`,
    );
  });

  test("no server: one line with where it looked and how to install", async () => {
    const root = newRoot();
    const [engine, ...rest] = await engines(p, root);
    expect(rest).toEqual([]);
    const err = await engine?.prepare(ctxFor(root)).then(
      () => undefined,
      (e: Error) => e,
    );
    expect(err?.message).toBe(
      `no Python language server found (checked ${root}/.venv/bin, ${root}/venv/bin, node_modules/.bin, PATH). Install it: pip install basedpyright (or npm i -D basedpyright)`,
    );
    expect(err?.message).not.toContain("\n");
  });

  test("unknown GROOT_PY_ENGINE warns and uses the default", async () => {
    const lines: string[] = [];
    const rt = { ...detectRuntime(), writeStderr: (t: string) => void lines.push(t) };
    const root = newRoot();
    put(join(root, ".venv/bin/basedpyright-langserver"));
    const odd = createPyProvider({ logger: createLogger(rt, "info"), engine: "jedi" });
    expect((await engines(odd, root)).map((e) => e.id)).toEqual(["basedpyright"]);
    expect(lines.join("")).toContain('unknown GROOT_PY_ENGINE "jedi", using the default');
  });
});

describe("TS and Python together", () => {
  test("a file goes to the provider that claims its extension", () => {
    const registry = new ProviderRegistry({
      runtime: detectRuntime(),
      logger: quiet,
      providers: [createTsProvider({ logger: quiet }), createPyProvider({ logger: quiet })],
    });
    expect(registry.providerFor("/w/a.ts").id).toBe("ts");
    expect(registry.providerFor("/w/a.py").id).toBe("py");
    expect(registry.providerFor("/w/a.pyi").id).toBe("py");
    expect(() => registry.providerFor("/w/a.md")).toThrow(
      "no provider for .md (supported: .ts .mts .cts .tsx .js .mjs .cjs .jsx .py .pyi)",
    );
  });
});

describe("basedpyright file move check", () => {
  const pathKind = async () => "dir" as const;
  test("a rename in the same folder passes", async () => {
    expect(
      await basedpyrightMoveCheck({ from: "/r/pkg/a.py", to: "/r/pkg/b.py", pathKind }),
    ).toBeUndefined();
  });
  test("a move to another folder is refused", async () => {
    const why = await basedpyrightMoveCheck({ from: "/r/pkg/a.py", to: "/r/lib/a.py", pathKind });
    expect(why).toContain("cannot update imports for a move to another folder");
  });
});

describe("Python provider: import quick fixes (spike S12 titles)", () => {
  const p = createPyProvider({ logger: quiet });
  test("single import fixes give their module", () => {
    expect(p.importFixModule?.("from pkg.util import slugify")).toBe("pkg.util");
    expect(p.importFixModule?.("import os.path")).toBe("os.path");
  });
  test("other quick fixes give undefined", () => {
    expect(p.importFixModule?.("Add `# pyright: ignore[reportUndefinedVariable]`")).toBeUndefined();
    expect(p.importFixModule?.("Organize imports")).toBeUndefined();
  });
});
