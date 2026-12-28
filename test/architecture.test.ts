// Who may import whom in src/, and no import cycles. Imports of types are cheap and checked apart:
// they vanish in the build.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { root } from "./helpers";

const src = join(root, "src");

/**
 * What each part may import: a folder of src/, a file in src/ (`boot`), or one file of a folder
 * (`core/paths`). A value import may be a type import too.
 */
const ALLOWED: Record<string, { values: string[]; types: string[] }> = {
  // The front end, on top of the layers shell → tools → core → lsp.
  groot: { values: ["boot", "logger", "runtime", "shell", "stdio-guard"], types: [] },
  // The one place that picks the providers.
  boot: { values: ["core", "providers", "tools"], types: ["logger", "runtime"] },
  shell: { values: ["tools", "core", "guide"], types: ["providers", "runtime"] },
  tools: { values: ["core", "lsp"], types: ["providers"] },
  core: { values: ["lsp"], types: ["logger", "providers", "runtime"] },
  lsp: { values: [], types: ["logger", "providers", "runtime"] },
  // Path helpers with no state; the rest of core stays out.
  providers: { values: ["core/paths"], types: ["logger", "lsp", "runtime"] },
  runtime: { values: [], types: [] },
  logger: { values: [], types: ["runtime"] },
  guide: { values: [], types: [] },
  "stdio-guard": { values: [], types: ["runtime"] },
};

interface Import {
  from: string;
  to: string;
  type: boolean;
}

/** `tools/format/body` → `tools`; `boot` → `boot`. */
const partOf = (file: string) => file.split("/")[0] as string;

/** The relative imports of a module: static, re-exports, for side effects, and `import()`. */
function importsOf(from: string, code: string, files: ReadonlySet<string>): Import[] {
  const out: Import[] = [];
  const add = (spec: string, type: boolean) => {
    const path = join(dirname(from), spec);
    const to = [path, join(path, "index")].find((f) => files.has(f));
    if (to) out.push({ from, to, type });
    // package.json, for the version, is the one other relative import.
    else if (!spec.endsWith(".json")) throw new Error(`${from}: cannot resolve ${spec}`);
  };
  for (const m of code.matchAll(
    /^(?:import|export)\s+(type\s)?([^;"']*?)\s*from\s+["'](\.[^"']*)["']/gm,
  )) {
    const names = (m[2] as string)
      .replace(/[{}]/g, " ")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    add(m[3] as string, m[1] !== undefined || names.every((n) => n.startsWith("type ")));
  }
  for (const m of code.matchAll(/^import\s+["'](\.[^"']*)["']/gm)) add(m[1] as string, false);
  for (const m of code.matchAll(/\bimport\(\s*["'](\.[^"']*)["']/g)) add(m[1] as string, false);
  return out;
}

/** Imports that the table does not allow, as `from → to`. */
function forbidden(imports: readonly Import[]): string[] {
  return imports
    .filter(({ from, to, type }) => {
      if (partOf(from) === partOf(to)) return false;
      const allowed = ALLOWED[partOf(from)];
      const ok = [...(allowed?.values ?? []), ...(type ? (allowed?.types ?? []) : [])];
      return !ok.includes(partOf(to)) && !ok.includes(to);
    })
    .map((i) => `${i.from} → ${i.to}${i.type ? " (type)" : ""}`);
}

/** One path per cycle of value imports, as `a → b → a`. */
function cycles(imports: readonly Import[]): string[] {
  const next = new Map<string, string[]>();
  for (const { from, to, type } of imports)
    if (!type) next.set(from, [...(next.get(from) ?? []), to]);
  const found: string[] = [];
  const done = new Set<string>();
  const visit = (file: string, path: string[]): void => {
    const at = path.indexOf(file);
    if (at >= 0) found.push([...path.slice(at), file].join(" → "));
    if (at >= 0 || done.has(file)) return;
    for (const to of next.get(file) ?? []) visit(to, [...path, file]);
    done.add(file);
  };
  for (const file of next.keys()) visit(file, []);
  return found;
}

const sources = (readdirSync(src, { recursive: true }) as string[])
  // lint-rules.test.ts writes short-lived probe folders into src/ at the same time.
  .filter((f) => f.endsWith(".ts") && !f.includes("__probe_"))
  .map((f) => ({ file: f.slice(0, -".ts".length), code: readFileSync(join(src, f), "utf8") }));
const files = new Set(sources.map((s) => s.file));
const imports = sources.flatMap((s) => importsOf(s.file, s.code, files));

describe("imports in src/", () => {
  test("every folder and top file has a row in the table", () => {
    expect([...new Set([...files].map(partOf))].sort()).toEqual(Object.keys(ALLOWED).sort());
  });

  test("only the allowed directions", () => {
    expect(forbidden(imports)).toEqual([]);
  });

  test("no cycle of value imports", () => {
    expect(cycles(imports)).toEqual([]);
  });

  // The files of the shell share types; a cycle of them hides which file owns what.
  test("no cycle in shell/, also of types", () => {
    const shell = imports.filter((i) => partOf(i.from) === "shell" && partOf(i.to) === "shell");
    expect(cycles(shell.map((i) => ({ ...i, type: false })))).toEqual([]);
  });

  test("the table has no entry that nothing uses", () => {
    const unused = Object.entries(ALLOWED).flatMap(([part, { values, types }]) => {
      const used = (to: string, type: boolean) =>
        imports.some(
          (i) => partOf(i.from) === part && i.type === type && [i.to, partOf(i.to)].includes(to),
        );
      return [
        ...values.filter((to) => !used(to, false)).map((to) => `${part} → ${to}`),
        ...types.filter((to) => !used(to, true)).map((to) => `${part} → ${to} (type)`),
      ];
    });
    expect(unused).toEqual([]);
  });
});

describe("the check itself", () => {
  const known = new Set(["core/a", "core/b", "core/paths", "tools/t", "tools/index", "lsp/l"]);
  const read = (from: string, code: string) => importsOf(from, code, known);

  test("a wrong direction is caught, in every form of import", () => {
    for (const code of [
      'import { t } from "../tools/t";',
      'import {\n  type A,\n  t,\n} from "../tools/t";',
      'export * from "../tools/t";',
      'import "../tools/t";',
      'const t = await import("../tools/t");',
    ])
      expect(forbidden(read("core/a", code))).toEqual(["core/a → tools/t"]);
    expect(forbidden(read("core/a", 'import { x } from "../tools";'))).toEqual([
      "core/a → tools/index",
    ]);
  });

  test("a type import has its own list", () => {
    const code = 'import type { L } from "../lsp/l";\nimport { type M } from "../lsp/l";';
    expect(forbidden(read("providers/p", code))).toEqual([]);
    expect(forbidden(read("providers/p", 'import { l } from "../lsp/l";'))).toEqual([
      "providers/p → lsp/l",
    ]);
    expect(forbidden(read("core/a", 'import type { T } from "../tools/t";'))).toEqual([
      "core/a → tools/t (type)",
    ]);
  });

  test("one allowed file does not open its folder", () => {
    expect(forbidden(read("providers/p", 'import { join } from "../core/paths";'))).toEqual([]);
    expect(forbidden(read("providers/p", 'import { a } from "../core/a";'))).toEqual([
      "providers/p → core/a",
    ]);
  });

  test("a cycle is caught; one through a type import is not a cycle", () => {
    const a = read("core/a", 'import { b } from "./b";');
    expect(cycles([...a, ...read("core/b", 'import { a } from "./a";')])).toEqual([
      "core/a → core/b → core/a",
    ]);
    expect(cycles([...a, ...read("core/b", 'import type { A } from "./a";')])).toEqual([]);
  });
});

describe("the working directory", () => {
  // Lint bans `process`, but not `runtime.cwd()`: the caller passes the folder.
  test("core, lsp, providers and tools never read it", () => {
    const readers = sources
      .filter((s) => /^(core|lsp|providers|tools)\//.test(s.file))
      .filter((s) => s.code.split("\n").some((l) => /^(?!\s*(\/\/|\/?\*)).*\bcwd\s*\(/.test(l)))
      .map((s) => s.file);
    expect(readers).toEqual([]);
  });
});
