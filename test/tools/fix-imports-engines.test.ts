// lsp_fix_imports on real servers: ts-ls, tsgo (TS 7 workspace) and basedpyright, on the
// spike S12 fixtures (a path alias, a barrel, a name two modules export, an unused import).
import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createPyProvider } from "../../src/providers/py";
import { createTsProvider } from "../../src/providers/ts";
import type { LanguageProvider } from "../../src/providers/types";
import { detectRuntime } from "../../src/runtime";
import { allTools } from "../../src/tools";
import { repoPyServer, repoTs7 } from "../fixture-helpers";
import { expectGolden } from "./golden";

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const TS: Record<string, string> = {
  "package.json": `{"name":"fx","type":"module"}\n`,
  "tsconfig.json": `{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","target":"es2022","noEmit":true,"types":[],"baseUrl":".","paths":{"@/*":["src/*"]}},"include":["src"]}\n`,
  "src/lib/date.ts": `export const format = (d: Date) => d.toISOString();\nexport const parse = (s: string) => new Date(s);\n`,
  "src/lib/money.ts": `export const format = (n: number) => n.toFixed(2);\n`,
  "src/lib/index.ts": `export * from "./date";\n`,
  "src/util/slug.ts": `export const slugify = (s: string) => s.toLowerCase();\nexport const lower = (s: string) => s.toLowerCase();\n`,
  "src/user.ts": `export interface User { name: string }\n`,
  "src/zeta.ts": `export const zeta = 3;\n`,
  "src/app.ts": `import { zeta } from "./zeta";\n\nexport const run = (u: User) => slugify(u.name) + lower("A") + format(new Date());\n`,
  "src/features/deep/page.ts": `export const p = slugify("A");\n`,
};

const PY: Record<string, string> = {
  "pyproject.toml": `[project]\nname = "fx"\nversion = "0"\n`,
  "pkg/__init__.py": "",
  "pkg/util.py": `def slugify(s: str) -> str:\n    return s.lower()\n`,
  "pkg/date.py": `def fmt(d) -> str:\n    return str(d)\n`,
  "pkg/money.py": `def fmt(n) -> str:\n    return str(n)\n`,
  "pkg/app.py": `import os\n\nX = slugify("A") + fmt(1)\n`,
};

function setup(files: Record<string, string>, provider: LanguageProvider, ts7 = false) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "groot-fix-imports-")));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  if (ts7) {
    mkdirSync(join(dir, "node_modules"));
    symlinkSync(repoTs7, join(dir, "node_modules/typescript"), "dir");
  }
  const core = createToolCore({ runtime, logger, providers: [provider], tools: allTools });
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanups.push(() => core.dispose());
  const run = (tool: string, args: Record<string, unknown>) => core.run(tool, args, { root: dir });
  const read = (rel: string) => readFileSync(join(dir, rel), "utf8");
  return { run, read };
}

for (const engine of ["ts-ls", "tsgo"] as const) {
  describe(`lsp_fix_imports (${engine})`, () => {
    test("adds the sure names, lists format, removes zeta, uses the alias", async () => {
      const { run, read } = setup(TS, createTsProvider({ logger }), engine === "tsgo");
      const files = ["src/app.ts", "src/features/deep/page.ts"];
      const r = await run("lsp_fix_imports", { files });
      expect(r.isError).toBeUndefined();
      expectGolden(`fix-imports-${engine}`, r.text);
      const app = read("src/app.ts");
      expect(app).not.toContain("zeta");
      // slugify and lower: one import line from one module.
      expect(app.match(/util\/slug/g)?.length).toBe(1);
      expect(app).not.toMatch(/\bformat\b.*from/);
      expect(read("src/features/deep/page.ts")).toContain("@/util/slug");
      // Nothing left but the format error.
      const d = await run("lsp_diagnostics", { files, severity: "error" });
      expect(d.text.match(/format/g)?.length).toBe(1);
    }, 60_000);
  });
}

describe("lsp_fix_imports (basedpyright)", () => {
  test("adds slugify, lists fmt, keeps the unused import and says so", async () => {
    const { run, read } = setup(PY, createPyProvider({ logger, serverPath: repoPyServer }));
    const r = await run("lsp_fix_imports", { files: ["pkg/app.py"] });
    expect(r.isError).toBeUndefined();
    expectGolden("fix-imports-basedpyright", r.text);
    const app = read("pkg/app.py");
    expect(app).toContain("from pkg.util import slugify");
    expect(app).toContain("import os");
    expect(app).not.toMatch(/import fmt/);
  }, 60_000);
});

describe("lsp_fix_imports on a TS 6 workspace: the ts-ls server, the file's indent", () => {
  const STYLE: Record<string, string> = {
    "package.json": `{"name":"fx","type":"module"}\n`,
    "tsconfig.json": `{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true,"types":[]},"include":["src"]}\n`,
    "src/m.ts": "export const a = 1\nexport const b = 2\nexport const c = 3\n",
    "src/add.ts": "import {\n  a,\n  b,\n} from './m'\n\nexport const x = a + b + c\n",
    "src/remove.ts": "import {\n  a,\n  b,\n  c,\n} from './m'\n\nexport const x = a + b\n",
    "src/only.ts": "import type { a } from './m'\n\nexport const k = 1\n",
  };

  test("a 2-space multi-line import stays 2-space after an add and after remove-unused", async () => {
    // No TypeScript of its own: tsgo (bundled TS 7) serves the root, ts-ls fixes the imports.
    const { run, read } = setup(STYLE, createTsProvider({ logger }));
    const r = await run("lsp_fix_imports", {
      files: ["src/add.ts", "src/only.ts", "src/remove.ts"],
    });
    expect(r.isError).toBeUndefined();
    // The file's last import goes: keywords and the module path are not listed as names.
    expect(r.text).toContain("src/only.ts\n  removed unused: a\n");
    expect(read("src/add.ts")).toBe(
      "import {\n  a,\n  b,\n  c,\n} from './m'\n\nexport const x = a + b + c\n",
    );
    const removed = read("src/remove.ts");
    expect(removed.split(" from ")[0]).not.toMatch(/\bc\b/);
    expect(removed).toContain("\n  a,\n  b");
    expect(removed).not.toMatch(/^ {4}/m);
    // Which servers served the root: tsgo, and the ts-ls server that fixed the imports.
    const status = (await run("groot_status", {})).text;
    expect(status).toMatch(/ {2}tsgo · TS 7\.\d+\.\d+ \((bundled|PATH)\) · ready/);
    expect(status).toMatch(
      / {2}typescript-language-server · diagnostics · TS 6\.\d+\.\d+ \(bundled\) · ready · [^·]+ · 3 open/,
    );
  }, 60_000);
});

describe("lsp_fix_imports on a TS 7 workspace (tsgo) keeps the file's style", () => {
  const STYLE7: Record<string, string> = {
    "package.json": `{"name":"fx","type":"module"}\n`,
    "tsconfig.json": `{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true,"types":[]},"include":["src"]}\n`,
    "src/m.ts": "export const a = 1\nexport const b = 2\nexport const c = 3\n",
    "src/z.ts": "export const zz = 1\n",
    // 2 spaces, no semicolons.
    "src/add2.ts": "import {\n  a,\n  b,\n} from './m'\n\nexport const x = a + b + c\n",
    "src/remove2.ts":
      "import {\n  a,\n  b,\n} from './m'\nimport { zz } from './z'\n\nexport const x = a + b\n",
    // 4 spaces, semicolons.
    "src/add4.ts": "import {\n    a,\n    b,\n} from './m';\n\nexport const x = a + b + c;\n",
    "src/remove4.ts":
      "import {\n    a,\n    b,\n} from './m';\nimport { zz } from './z';\n\nexport const x = a + b;\n",
  };

  test("2-space no-semicolon and 4-space semicolon files keep their style after an add and a remove", async () => {
    const { run, read } = setup(STYLE7, createTsProvider({ logger }), true);
    const r = await run("lsp_fix_imports", {
      files: ["src/add2.ts", "src/remove2.ts", "src/add4.ts", "src/remove4.ts"],
    });
    expect(r.isError).toBeUndefined();
    expect(read("src/add2.ts")).toBe(
      "import {\n  a,\n  b,\n  c,\n} from './m'\n\nexport const x = a + b + c\n",
    );
    expect(read("src/add4.ts")).toBe(
      "import {\n    a,\n    b,\n    c,\n} from './m';\n\nexport const x = a + b + c;\n",
    );
    expect(read("src/remove2.ts")).toBe(
      "import {\n  a,\n  b,\n} from './m'\n\nexport const x = a + b\n",
    );
    expect(read("src/remove4.ts")).toBe(
      "import {\n    a,\n    b,\n} from './m';\n\nexport const x = a + b;\n",
    );
    const status = (await run("groot_status", {})).text;
    expect(status).toMatch(/ {2}tsgo · TS 7\.\d+\.\d+ \(workspace\) · ready/);
    expect(status).not.toContain("diagnostics");
  }, 60_000);
});
