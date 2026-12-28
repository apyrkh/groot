import { describe, expect, test } from "bun:test";
import type {
  ProviderFound,
  ServerStatus,
  StatusSnapshot,
  StoppedStatus,
} from "../../src/core/status";
import { tsSignatureLines } from "../../src/providers/ts/signature";
import { formatDefinition, SIGNATURE_MAX_LINES } from "../../src/tools/format/definition";
import {
  type FileSection,
  formatDiagnostics,
  toDiagItem,
} from "../../src/tools/format/diagnostics";
import {
  formatHover,
  HOVER_MAX_MEMBERS,
  MEMBER_MAX_CHARS,
  stripMarkdownFences,
} from "../../src/tools/format/hover";
import { formatReferences, type RefItem } from "../../src/tools/format/references";
import {
  formatTestReferences,
  type TestReferencesInput,
  type TestUse,
} from "../../src/tools/format/test-references";
import { clip, identifierAt } from "../../src/tools/format/shared";
import { formatStatus } from "../../src/tools/format/status";
import { hoverText } from "../../src/tools/hover";
import { expectGolden } from "./golden";

const root = "/w";

describe("formatDefinition", () => {
  const t = (path: string, line: number, column: number, lineText: string) => ({
    path,
    line,
    column,
    lineText,
  });
  test("single", () => {
    expectGolden(
      "fmt-definition-single",
      formatDefinition({
        root,
        symbol: "parseConfig",
        at: { line: 3, column: 5 },
        targets: [
          t("/w/src/config/parse.ts", 42, 17, "export function parseConfig(raw: string): Config {"),
        ],
      }),
    );
  });
  test("many, outside root, notes", () => {
    const targets = Array.from({ length: 7 }, (_, i) =>
      t(`/w/src/f${i}.ts`, i + 1, 1, `  decl${i}  `),
    );
    targets[0] = t("/lib/lib.d.ts", 9, 4, "declare const x: number;");
    expectGolden(
      "fmt-definition-many",
      formatDefinition({
        root,
        symbol: "x",
        at: { line: 1, column: 1 },
        targets,
        notes: [
          "(resolved at line 2)",
          "(the language server was still loading after 15.0 s; the answer may be incomplete)",
        ],
      }),
    );
  });
  test("none", () => {
    expectGolden(
      "fmt-definition-none",
      formatDefinition({ root, symbol: "x", at: { line: 4, column: 9 }, targets: [] }),
    );
  });
  test("implementations: header, page, hint", () => {
    const targets = Array.from({ length: 25 }, (_, i) =>
      t(`/w/src/f${i}.ts`, i + 1, 1, `class C${i} implements X {`),
    );
    const base = { root, symbol: "X", at: { line: 1, column: 1 }, kind: "implementation" as const };
    expectGolden(
      "fmt-definition-impl",
      formatDefinition({ ...base, targets: targets.slice(0, 2) }),
    );
    expectGolden("fmt-definition-impl-page", formatDefinition({ ...base, targets }));
    expectGolden("fmt-definition-impl-last", formatDefinition({ ...base, targets, offset: 20 }));
    expectGolden(
      "fmt-definition-impl-past",
      formatDefinition({ ...base, targets: targets.slice(0, 2), offset: 9 }),
    );
    expectGolden(
      "fmt-definition-impl-one",
      formatDefinition({ ...base, targets: targets.slice(0, 1) }),
    );
  });
  describe("body", () => {
    const fn = [
      "export const compose = <E extends Env = Env>(",
      "  middleware: [Handler][],",
      "): ((context: Context, next?: Next) => Promise<Context>) => {",
      "",
      "  return (context, next) => dispatch(0)\t ",
      "}",
    ];
    const body = (startLine: number, lines: string[], members = false) => ({
      startLine,
      endLine: startLine + lines.length - 1,
      lines,
      members,
    });
    const at = { line: 3, column: 5 };
    test("a function: span on the arrow line, plain lines, blank kept", () =>
      expectGolden(
        "fmt-definition-body",
        formatDefinition({
          root,
          symbol: "compose",
          at,
          targets: [{ ...t("/w/src/compose.ts", 15, 14, fn[0] as string), body: body(15, fn) }],
        }),
      ));
    const long = Array.from(
      { length: 95 },
      (_, i) => `  line${i} ${"x".repeat(i === 2 ? 250 : 3)}`,
    );
    test("over the cap: 60 lines, then the cut line", () =>
      expectGolden(
        "fmt-definition-body-cap",
        formatDefinition({
          root,
          symbol: "run",
          at,
          targets: [{ ...t("/w/a.ts", 10, 1, "function run() {"), body: body(10, long) }],
        }),
      ));
    test("a little over 60 lines, up to 80: printed whole, no cut line", () => {
      for (const n of [65, 80]) {
        const text = formatDefinition({
          root,
          symbol: "run",
          at,
          targets: [
            { ...t("/w/a.ts", 10, 1, "function run() {"), body: body(10, long.slice(0, n)) },
          ],
        });
        expect(text.split("\n").filter((l) => l.trim().startsWith("line"))).toHaveLength(n);
        expect(text).not.toContain("more lines");
      }
    });
    test("just over the soft cap: 60 lines and a cut line that hides 21", () =>
      expectGolden(
        "fmt-definition-body-cap-81",
        formatDefinition({
          root,
          symbol: "run",
          at,
          targets: [
            { ...t("/w/a.ts", 10, 1, "function run() {"), body: body(10, long.slice(0, 81)) },
          ],
        }),
      ));
    test("a class over the cap: the cut line offers outline", () =>
      expectGolden(
        "fmt-definition-body-cap-class",
        formatDefinition({
          root,
          symbol: "Box",
          at,
          targets: [{ ...t("/w/a.ts", 10, 7, "class Box {"), body: body(10, long, true) }],
        }),
      ));
    test("no symbol at the target", () =>
      expectGolden(
        "fmt-definition-body-none",
        formatDefinition({
          root,
          symbol: "x",
          at,
          targets: [t("/w/a.ts", 2, 7, "const x = 1;")],
          noBody: "symbol",
          notes: ["(resolved at line 2)"],
        }),
      ));
    test("library source", () =>
      expectGolden(
        "fmt-definition-body-library",
        formatDefinition({
          root,
          symbol: "List",
          at,
          targets: [t("lib://std/List", 1, 1, "interface List<E> extends Collection<E> {")],
          noBody: "library",
        }),
      ));
    test("several targets: the body on one, the others one line", () =>
      expectGolden(
        "fmt-definition-body-many",
        formatDefinition({
          root,
          symbol: "parse",
          at,
          targets: [
            t("/w/a.ts", 1, 17, "export function parse(x: string): A;"),
            t("/w/a.ts", 2, 17, "export function parse(x: number): B;"),
            {
              ...t("/w/a.ts", 3, 17, "export function parse(x: unknown) {"),
              body: body(3, ["export function parse(x: unknown) {", "  return x;", "}"]),
            },
          ],
        }),
      ));
  });
  describe("signature (no body)", () => {
    // Lines from the target line to the symbol's end, cut by the TS bracket rule.
    const sig = (startLine: number, endLine: number, src: readonly string[]) => {
      const from = src.slice(0, Math.min(endLine - startLine + 1, SIGNATURE_MAX_LINES));
      const { count, open } = tsSignatureLines(from, SIGNATURE_MAX_LINES);
      return { startLine, endLine, lines: from.slice(0, count), open };
    };
    const at = { line: 1, column: 1 };
    test("multi-line signature: the range, the lines until the brackets close", () => {
      const src = [
        "export const drawShots = (",
        "  ctx: CanvasRenderingContext2D,",
        '  shots: readonly Shot[], // ")" in a comment',
        '  color = ")",',
        "): void => {",
        "  for (const s of shots) draw(ctx, s, color);",
        "  ctx.restore();",
        "};",
      ];
      expectGolden(
        "fmt-definition-signature",
        formatDefinition({
          root,
          symbol: "drawShots",
          at,
          targets: [{ ...t("/w/a.ts", 3, 14, src[0] as string), signature: sig(3, 10, src) }],
        }),
      );
    });
    test("one-line declaration", () =>
      expectGolden(
        "fmt-definition-signature-one-line",
        formatDefinition({
          root,
          symbol: "LIMIT",
          at,
          targets: [
            {
              ...t("/w/a.ts", 19, 14, "export const LIMIT = 42;"),
              signature: sig(19, 19, ["export const LIMIT = 42;"]),
            },
          ],
        }),
      ));
    test("a 12-line parameter list: 10 lines, then …", () => {
      const src = [
        "export function make(",
        ...Array.from({ length: 11 }, (_, i) => `  p${i}: string,`),
        "): void {",
        "}",
      ];
      const out = formatDefinition({
        root,
        symbol: "make",
        at,
        targets: [{ ...t("/w/a.ts", 5, 17, src[0] as string), signature: sig(5, 18, src) }],
      });
      expectGolden("fmt-definition-signature-cut", out);
      expect(out.split("\n")).toHaveLength(1 + 10 + 1);
    });
    test("several targets: one with a symbol, one without", () =>
      expectGolden(
        "fmt-definition-signature-many",
        formatDefinition({
          root,
          symbol: "parse",
          at,
          targets: [
            {
              ...t("/w/a.ts", 3, 17, "export function parse(x: unknown) {"),
              signature: sig(3, 5, ["export function parse(x: unknown) {", "  return x;", "}"]),
            },
            t("/w/b.js", 7, 5, "  parse: parseAny,"),
          ],
        }),
      ));
  });
  test("no type definition, no implementations", () => {
    const base = { root, symbol: "x", at: { line: 4, column: 9 }, targets: [] };
    expectGolden("fmt-definition-type-none", formatDefinition({ ...base, kind: "type" }));
    expectGolden("fmt-definition-impl-none", formatDefinition({ ...base, kind: "implementation" }));
  });
  test("long signature is clipped", () => {
    const out = formatDefinition({
      root,
      symbol: "x",
      at: { line: 1, column: 1 },
      targets: [t("/w/a.ts", 1, 1, `const x = ${"y".repeat(300)}`)],
    });
    expect(out.split("\n")[1]?.length).toBe(2 + 120 + 1);
  });
});

describe("formatHover", () => {
  test("fences stripped, docs kept", () => {
    expectGolden(
      "fmt-hover-docs",
      formatHover({
        symbol: "parseConfig",
        at: { line: 1, column: 1 },
        text: "```typescript\nfunction parseConfig(raw: string): Config\n```\n\n\n\nParses raw config text.\nThrows ConfigError on invalid input.",
      }),
    );
  });
  test("long text is cut with a count", () => {
    const text = `\`\`\`ts\nfunction f(): void\n\`\`\`\n${Array.from({ length: 80 }, (_, i) => `Doc line number ${i} with some words`).join("\n")}`;
    const out = formatHover({ symbol: "f", at: { line: 1, column: 1 }, text });
    expectGolden("fmt-hover-long", out);
    expect(out.length).toBeLessThan(1600);
  });
  test("empty", () => {
    expectGolden(
      "fmt-hover-empty",
      formatHover({
        symbol: "x",
        at: { line: 2, column: 3 },
        text: "  \n",
        notes: ["(resolved at line 3)"],
      }),
    );
  });
  test("interface members: one, many with a cap, long and split ones", () => {
    const at = { line: 1, column: 1 };
    const one = formatHover({
      symbol: "P",
      at,
      text: "interface P",
      members: {
        name: "P",
        file: "src/p.ts",
        line: 4,
        members: [{ line: 5, text: "  a:   string;", multiline: false }],
      },
      notes: ["(resolved at line 2)"],
    });
    expect(one).toBe(
      "interface P\n1 member of P, src/p.ts:4\n  5  a: string;\n(resolved at line 2)",
    );
    const members = Array.from({ length: 34 }, (_, i) => ({
      line: 10 + i,
      text: i === 0 ? `  style: ${"x".repeat(200)}` : `  m${i}: number;`,
      multiline: i === 1,
    }));
    const many = formatHover({
      symbol: "P",
      at,
      text: "interface P",
      members: { name: "P", file: "src/p.ts", line: 9, members },
    });
    expectGolden("fmt-hover-members-cap", many);
    const lines = many.split("\n");
    expect(lines).toHaveLength(2 + HOVER_MAX_MEMBERS + 1);
    expect(lines[2]?.length).toBe(4 + 2 + MEMBER_MAX_CHARS);
    expect(lines.at(-1)).toBe("… 4 more members, from line 40");
    const split = formatHover({
      symbol: "P",
      at,
      text: "interface P",
      members: {
        name: "P",
        file: "src/p.ts",
        line: 4,
        members: [
          { line: 5, text: "  onRemove(\n    id: string,\n  ): void;", multiline: false },
          {
            line: 8,
            text: "  pair: [\n    a: string,\n    b: { x: number },\n  ];",
            multiline: false,
          },
        ],
      },
    });
    expect(split.split("\n").slice(2)).toEqual([
      "  5  onRemove(id: string): void;",
      "  8  pair: [a: string, b: { x: number }];",
    ]);
    const oneLine = formatHover({
      symbol: "P",
      at,
      text: "interface P",
      members: {
        name: "P",
        file: "src/p.ts",
        line: 4,
        members: [
          { line: 4, text: "interface P { x: number; y: number }", multiline: false },
          { line: 4, text: "interface P { x: number; y: number }", multiline: false },
        ],
      },
    });
    expect(oneLine).toBe(
      "interface P\n2 members of P, src/p.ts:4\n  4  interface P { x: number; y: number }",
    );
    // A head (what the interface extends): "own" members, and the head after the name.
    const head = (h: string, n: number) =>
      formatHover({
        symbol: "P",
        at,
        text: "interface P",
        members: {
          name: "P",
          head: h,
          file: "src/p.ts",
          line: 4,
          members: [{ line: 5, text: "  x: number;", multiline: false }].slice(0, n),
        },
      }).split("\n")[1];
    expect(head("extends A, B<C>", 1)).toBe("1 own member of P extends A, B<C>, src/p.ts:4");
    expect(head("<T> extends A", 0)).toBe("0 own members of P<T> extends A, src/p.ts:4");
    // A long head is cut: the line stays readable.
    const long = head(`extends ${"Base, ".repeat(40)}Last`, 1) ?? "";
    expect(long.length).toBeLessThan(140);
    expect(long).toEndWith("…, src/p.ts:4");
  });
  test("strip keeps inline backticks", () => {
    expect(stripMarkdownFences("a `b` c\n~~~\ncode\n~~~")).toBe("a `b` c\ncode");
  });
  test("hover content shapes", () => {
    expect(hoverText({ contents: { kind: "markdown", value: "m" } })).toBe("m");
    expect(hoverText({ contents: "s" })).toBe("s");
    expect(hoverText({ contents: [{ language: "ts", value: "a" }, "b"] })).toBe("a\n\nb");
    expect(hoverText(null)).toBe("");
  });
});

describe("formatReferences", () => {
  const refs: RefItem[] = [
    { path: "/w/src/cli.ts", line: 12, column: 9, lineText: "  const cfg = parseConfig(raw)" },
    { path: "/w/src/cli.ts", line: 48, column: 3, lineText: "parseConfig(text, { strict: true })" },
    {
      path: "/w/src/server/boot.ts",
      line: 7,
      column: 10,
      lineText: "import { parseConfig } from '../config'",
    },
    { path: "/w/src/server/boot.ts", line: 120, column: 1, lineText: `x${"y".repeat(200)}` },
    { path: "/w/src/z.ts", line: 1, column: 1, lineText: "parseConfig()" },
  ];
  const base = { root, symbol: "parseConfig", at: { line: 1, column: 1 }, refs, snippets: true };
  test("all on one page", () => {
    expectGolden("fmt-refs-all", formatReferences({ ...base, limit: 30, offset: 0 }));
  });
  test("first page is truncated with a next offset", () => {
    expectGolden("fmt-refs-page1", formatReferences({ ...base, limit: 2, offset: 0 }));
  });
  test("last page", () => {
    expectGolden("fmt-refs-page3", formatReferences({ ...base, limit: 2, offset: 4 }));
  });
  test("snippets off", () => {
    expectGolden(
      "fmt-refs-nosnip",
      formatReferences({ ...base, limit: 30, offset: 0, snippets: false }),
    );
  });
  test("auto: compact with the hint on a page and on the last page", () => {
    const auto = { ...base, snippets: false, snippetsHint: true };
    expectGolden("fmt-refs-auto-page", formatReferences({ ...auto, limit: 2, offset: 0 }));
    expectGolden("fmt-refs-auto-last", formatReferences({ ...auto, limit: 2, offset: 4 }));
    expectGolden("fmt-refs-auto-all", formatReferences({ ...auto, limit: 30, offset: 0 }));
  });
  test("enclosing names: runs in the compact form, a prefix with snippets", () => {
    const f = "/w/src/app.ts";
    const named: RefItem[] = [
      { path: f, line: 3, column: 10, lineText: "import { parseConfig } from './config'" },
      { path: f, line: 12, column: 9, name: "run", lineText: "const a = parseConfig(x)" },
      { path: f, line: 14, column: 3, name: "run", lineText: "parseConfig(y)" },
      { path: f, line: 30, column: 5, name: "App.start", lineText: "parseConfig(z)" },
      { path: f, line: 41, column: 1, lineText: "export default parseConfig" },
      { path: f, line: 50, column: 7, name: "run", lineText: "" },
      { path: "/w/src/b.ts", line: 2, column: 1, name: "main", lineText: "parseConfig()" },
    ];
    const args = { ...base, refs: named, limit: 30, offset: 0 };
    expectGolden("fmt-refs-names", formatReferences({ ...args, snippets: false }));
    expectGolden("fmt-refs-names-snippets", formatReferences(args));
  });
  test("explicit false has no hint", () => {
    expect(formatReferences({ ...base, snippets: false, limit: 30, offset: 0 })).not.toContain(
      "--snippets",
    );
  });
  test("none and past the end", () => {
    expectGolden("fmt-refs-none", formatReferences({ ...base, refs: [], limit: 30, offset: 0 }));
    expectGolden(
      "fmt-refs-past",
      formatReferences({
        ...base,
        limit: 30,
        offset: 9,
        notes: [
          "(the language server was still loading after 2.0 s; the answer may be incomplete)",
        ],
      }),
    );
  });
});

describe("identifierAt", () => {
  test("finds the word and falls back", () => {
    expect(identifierAt("const a = parseConfig(x)", 12, "?")).toBe("parseConfig");
    expect(identifierAt("const a = parseConfig(x)", 11, "?")).toBe("parseConfig");
    expect(identifierAt("  ", 1, "fb")).toBe("fb");
    expect(identifierAt("const 😀x = 1", 9, "?")).toBe("x");
    expect(identifierAt("export const x = add", 20, "?")).toBe("add");
    expect(identifierAt("", 0, "fb")).toBe("fb");
  });
});

describe("edge cases", () => {
  test("no symbol name: answer lines have no empty label", () => {
    const at = { line: 1, column: 1 };
    const target = { path: "/w/a.ts", line: 1, column: 1, lineText: "x" };
    expect(formatDefinition({ root, symbol: "", at, targets: [target] })).toBe("→ a.ts:1:1\n  x");
    const refs = [{ path: "/w/a.ts", line: 1, column: 1 }];
    const r = { root, symbol: "", at, refs, limit: 30, snippets: false };
    expect(formatReferences({ ...r, offset: 0 })).toBe("1 ref in 1 file\na.ts  1:1");
    expect(formatReferences({ ...r, offset: 3 })).toStartWith("1 ref, --offset 3");
  });
  test("cuts never split a surrogate pair", () => {
    expect(clip(`${"a".repeat(99)}😀b`, 100)).toBe(`${"a".repeat(99)}…`);
    const hover = formatHover({
      symbol: "x",
      at: { line: 1, column: 1 },
      text: `${"a".repeat(1499)}😀z`,
    });
    expect(hover).toStartWith(`${"a".repeat(1499)}\n(… 3 more chars cut)`);
  });
  test("hover with no contents", () => {
    expect(hoverText({} as never)).toBe("");
    expect(hoverText({ contents: null })).toBe("");
  });
});

describe("formatDiagnostics", () => {
  const d = (
    severity: number,
    line: number,
    character: number,
    message: string,
    code?: number | string,
    source?: string,
  ) =>
    toDiagItem({
      range: { start: { line, character }, end: { line, character: character + 1 } },
      severity,
      message,
      ...(code !== undefined ? { code } : {}),
      ...(source ? { source } : {}),
    });

  const mixed = [
    d(2, 29, 0, "'x' is declared but its value is never read.", 6133, "ts"),
    d(
      1,
      11,
      8,
      "Argument of type 'number' is not assignable to\n  parameter of type 'string'.",
      2345,
      "ts",
    ),
    d(3, 1, 1, "info text", "custom-rule", "lint"),
    d(4, 2, 1, "hint text"),
  ];

  test("errors and warnings, clean file, errors per file", () => {
    expectGolden(
      "fmt-diag-default",
      formatDiagnostics(
        [
          { path: "src/cli.ts", items: mixed },
          { path: "src/server/boot.ts", items: [] },
          { path: "src/gone.ts", error: "file not found" },
        ],
        "warning",
      ),
    );
  });

  test("a file that was not checked: its own section, not in the clean line", () =>
    expectGolden(
      "fmt-diag-not-checked",
      formatDiagnostics(
        [
          {
            path: "test/a.test.ts",
            notChecked: {
              config: "tsconfig.test.json",
              why: "which tsgo cannot load; run the project's own check for that config",
            },
          },
          { path: "src/lib.ts", items: [] },
        ],
        "warning",
      ),
    ));

  test("severity all and error", () => {
    expectGolden("fmt-diag-all", formatDiagnostics([{ path: "a.ts", items: mixed }], "all"));
    expectGolden("fmt-diag-error", formatDiagnostics([{ path: "a.ts", items: mixed }], "error"));
  });

  test("only filtered-out items means clean", () => {
    expect(formatDiagnostics([{ path: "a.ts", items: [d(4, 0, 0, "h")] }], "warning")).toBe(
      "clean: a.ts",
    );
  });

  test("more than 5 clean files become a count", () => {
    const clean = Array.from({ length: 7 }, (_, i) => ({ path: `c${i}.ts`, items: [] }));
    expectGolden(
      "fmt-diag-clean-many",
      formatDiagnostics(
        [clean[0] as FileSection, { path: "a.ts", items: mixed }, ...clean.slice(1)],
        "warning",
      ),
    );
    expect(formatDiagnostics(clean.slice(0, 5), "warning")).toBe(
      "clean: c0.ts, c1.ts, c2.ts, c3.ts, c4.ts",
    );
    expect(formatDiagnostics(clean.slice(0, 1), "warning")).toBe("clean: c0.ts");
  });

  test("a file whose check did not finish keeps its own section and is never called clean", () => {
    expect(
      formatDiagnostics(
        [
          {
            path: "a.ts",
            items: [],
            notes: ["(the type check did not finish in 30 s; errors may be missing)"],
          },
          { path: "b.ts", items: [] },
        ],
        "warning",
      ),
    ).toBe(
      "a.ts — not finished\n(the type check did not finish in 30 s; errors may be missing)\nclean: b.ts",
    );
  });

  test("at most 10 warnings per file, errors first", () => {
    const items = [
      ...Array.from({ length: 148 }, (_, i) => d(2, i, 0, `w${i}`, 6133, "ts")),
      d(1, 200, 0, "e1", 2322, "ts"),
      d(1, 201, 0, "e2", 2322, "ts"),
    ];
    expectGolden("fmt-diag-warnings", formatDiagnostics([{ path: "a.ts", items }], "warning"));
    expectGolden(
      "fmt-diag-warnings-all",
      formatDiagnostics([{ path: "a.ts", items: [...items, ...mixed] }], "all"),
    );
  });

  test("severity error with warnings gives no warnings line", () => {
    const text = formatDiagnostics([{ path: "a.ts", items: mixed }], "error");
    expect(text).not.toContain("warning");
  });

  test("errors and hints cut by the cap have a count and no hint", () => {
    const items = [
      ...Array.from({ length: 52 }, (_, i) => d(1, i, 0, `e${i}`, 1, "ts")),
      ...Array.from({ length: 3 }, (_, i) => d(4, i, 0, `h${i}`, 1, "ts")),
    ];
    const text = formatDiagnostics([{ path: "a.ts", items }], "all");
    expect(text).toContain("\n+2 more errors\n+3 more info and hints");
    expect(text).not.toContain("cap");
  });

  test("cap of 50 per file with counts, stale note, trailing notes", () => {
    const many = Array.from({ length: 52 }, (_, i) => d(1, i, 0, `e${i}`, 1, "ts"));
    expectGolden(
      "fmt-diag-truncated",
      formatDiagnostics(
        [
          {
            path: "a.ts",
            items: many,
            notes: ["(the type check did not finish in 5 s; errors may be missing)"],
          },
        ],
        "warning",
        ["(the language server was still loading after 8.2 s; the answer may be incomplete)"],
      ),
    );
  });
});

describe("formatStatus", () => {
  const MB = 1024 * 1024;
  const head = {
    version: "0.2.0",
    pid: 4121,
    runtime: "node",
    runtimeVersion: "24.11.0",
    home: "/Users/me",
  };
  const ts = (over: Partial<ServerStatus> = {}): ServerStatus => ({
    language: "ts",
    root: "/Users/me/repo",
    engine: "typescript-language-server",
    detail: "TS 6.0.3 (workspace)",
    state: "ready",
    rssBytes: 1229 * MB,
    openDocs: 14,
    idleMs: 125_000,
    ...over,
  });
  const snap = (...servers: ServerStatus[]): StatusSnapshot => ({ ...head, servers });

  test("no server", () => expectGolden("fmt-status-none", formatStatus(snap())));
  test("ready", () => expectGolden("fmt-status-ready", formatStatus(snap(ts()))));
  test("warming", () =>
    expectGolden(
      "fmt-status-warming",
      formatStatus(
        snap(ts({ state: "warming", warmingMs: 3400, rssBytes: 640 * MB, idleMs: 2000 })),
      ),
    ));
  test("starting", () =>
    expectGolden(
      "fmt-status-starting",
      formatStatus(
        snap({
          language: "ts",
          root: "/Users/me/repo",
          engine: "vtsls",
          state: "starting",
          openDocs: 0,
        }),
      ),
    ));
  test("starting, engine not known yet", () =>
    expect(
      formatStatus(
        snap({
          language: "ts",
          root: "/Users/me/repo",
          engine: "",
          state: "starting",
          openDocs: 0,
        }),
      ).split("\n")[1],
    ).toBe("ts  ~/repo · starting"));
  test("tsgo", () =>
    expectGolden(
      "fmt-status-tsgo",
      formatStatus(snap(ts({ engine: "tsgo", detail: "TS 7.0.2 (workspace)", rssBytes: 90 * MB }))),
    ));
  test("tsgo with a diagnostics server", () =>
    expectGolden(
      "fmt-status-diagnostics-server",
      formatStatus(
        snap(
          ts({ engine: "tsgo", detail: "TS 7.0.2 (bundled)", rssBytes: 90 * MB }),
          ts({ purpose: "diagnostics", openDocs: 2, rssBytes: 640 * MB }),
        ),
      ),
    ));
  test("busy", () => {
    const { idleMs: _idle, ...busy } = ts({ openDocs: 1 });
    expectGolden("fmt-status-busy", formatStatus(snap(busy)));
  });
  test("rss unknown", () => {
    const { rssBytes: _rss, ...noRss } = ts();
    expectGolden("fmt-status-rss-unknown", formatStatus(snap(noRss)));
  });
  test("two roots, sorted, MB and GB", () =>
    expectGolden(
      "fmt-status-two-roots",
      formatStatus(
        snap(
          ts({ root: "/work/b", rssBytes: 1.2 * 1024 * MB, openDocs: 3, idleMs: 30_000 }),
          ts({ root: "/Users/me", rssBytes: 640 * MB, openDocs: 0, idleMs: 0 }),
          ts({ root: "/Users/me/a", state: "restarting", rssBytes: 100 * MB, idleMs: 3_700_000 }),
        ),
      ),
    ));
  const foundTs: ProviderFound = {
    label: "TypeScript",
    settings: [],
    engines: [
      {
        name: "tsgo",
        role: "first",
        found: true,
        source: "project",
        path: "/Users/me/repo/node_modules/@typescript/typescript-darwin-arm64/lib/tsc",
        detail: "TS 7.0.2",
      },
      {
        name: "typescript-language-server",
        role: "fallback",
        found: true,
        source: "bundled",
        path: "/Users/me/.npm/groot/node_modules/typescript-language-server/lib/cli.mjs",
        detail: "TS 6.0.3 (bundled)",
      },
    ],
  };
  const shellSnap = (found: ProviderFound[]): StatusSnapshot => ({
    ...head,
    servers: [],
    oneShot: true,
    root: "/Users/me/repo",
    found,
  });
  test("a root name inside another path is not cut out of it", () => {
    const p = {
      ...foundTs,
      engines: [
        { name: "tsgo", found: true as const, source: "project", path: "/home/u/proj/x/tsc" },
      ],
    };
    const out = formatStatus({ ...shellSnap([p]), root: "/proj", home: "/Users/me" });
    expect(out).toContain("/home/u/proj/x/tsc");
  });
  test("one-shot: no pid, no session, the found engines", () =>
    expectGolden("fmt-status-found", formatStatus(shellSnap([foundTs]))));
  test("one-shot: a missing engine, a setting, a wrong override", () =>
    expectGolden(
      "fmt-status-found-missing",
      formatStatus(
        shellSnap([
          {
            label: "TypeScript",
            settings: ["GROOT_TS_ENGINE=vtsls"],
            engines: [
              {
                name: "vtsls",
                found: false,
                checked: [
                  "GROOT_TS_SERVER_PATH (unset)",
                  "/Users/me/repo/node_modules/.bin",
                  "PATH",
                ],
                install: "npm i -D @vtsls/language-server",
              },
              {
                name: "other",
                found: false,
                checked: ["GROOT_TS_SERVER_PATH=/Users/me/x (does not exist)"],
              },
            ],
          },
        ]),
      ),
    ));
  test("one-shot: no language server known", () =>
    expectGolden("fmt-status-found-none", formatStatus(shellSnap([]))));
  test("a session shows the running servers, then the found engines", () =>
    expectGolden(
      "fmt-status-session-found",
      formatStatus({ ...snap(ts()), root: "/Users/me/repo", found: [foundTs] }),
    ));
  const stopped = (over: Partial<StoppedStatus>): StoppedStatus => ({
    language: "ts",
    root: "/Users/me/wt-a",
    engine: "typescript-language-server",
    ageMs: 180_000,
    reason: { kind: "idle" },
    ...over,
  });
  test("a server stopped for idle time", () =>
    expectGolden(
      "fmt-status-stopped-idle",
      formatStatus({ ...snap(ts()), stopped: [stopped({ ageMs: 40_000 })] }),
    ));
  test("stopped by the memory budget and the server cap, newest first", () =>
    expectGolden(
      "fmt-status-stopped-budget",
      formatStatus({
        ...snap(ts()),
        stopped: [
          stopped({
            root: "/work/b",
            language: "ts",
            engine: "tsgo",
            ageMs: 2 * 3_600_000 + 60_000,
            reason: { kind: "cap", limit: 8 },
          }),
          stopped({ reason: { kind: "memory", budgetBytes: 4.5 * 1024 * MB } }),
        ],
      }),
    ));
  test("all servers stopped", () =>
    expectGolden(
      "fmt-status-all-stopped",
      formatStatus({ ...snap(), stopped: [stopped({ ageMs: 12 * 60_000 })] }),
    ));
});

describe("formatTestReferences", () => {
  const path = "/w/src/a.test.ts";
  const adds = { name: 'test("adds")', startLine: 5, endLine: 8 };
  const uses: TestUse[] = [
    { path, line: 6, column: 3, test: adds },
    { path, line: 7, column: 3, test: adds },
    { path, line: 12, column: 1, name: "make" },
    { path, line: 13, column: 4, name: "make" },
    { path, line: 20, column: 1 },
    { path: "/w/src/b.test.ts", line: 3, column: 1, unread: true },
  ];
  const base = { root, symbol: "add", uses, refs: 9, limit: 100, offset: 0 };
  const text = (more: Partial<TestReferencesInput>) => formatTestReferences({ ...base, ...more });
  test("tests, helpers, files that only import; pages; none", () => {
    const onlyImport = Array.from({ length: 7 }, (_, i) => `/w/src/i${i}.test.ts`);
    expectGolden(
      "fmt-refs-tests",
      [
        text({ onlyImport, notes: ["(a note)"] }),
        text({ limit: 2, offset: 2, onlyImport }),
        text({ offset: 6 }),
        text({ uses: uses.slice(2, 5) }),
        text({ uses: [] }),
        text({ uses: [], refs: 0 }),
      ].join("\n---\n"),
    );
  });
});
