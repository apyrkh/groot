import { fileArg } from "../core/args";
import { splitLines } from "../core/position";
import type { ToolSpec } from "../core/tool-core";
import { RequestTimeoutError } from "../lsp/client";
import type {
  LanguageProvider,
  OutlineExports,
  OutlineSymbol,
  SourceRange,
  StructureNode,
} from "../providers/types";
import {
  type DocumentSymbol,
  type LspPosition,
  type LspRange,
  PLAIN_NAME,
  type SymbolInformation,
} from "./common";
import {
  OUTLINE_MAX_DEPTH,
  type OutlineNode,
  outlineText,
  parseErrorNote,
  REEXPORT_LABEL,
  structureRefused,
} from "./format/outline";
import { displayPath, trailer } from "./format/shared";
import { linesWithoutRanges, noRangesNote, type RangeChain, rangesAt } from "./ranges";
import { isTestFile, withTestCalls } from "./test-calls";

/** LSP SymbolKind names. */
export const SYMBOL_KINDS: Record<number, string> = {
  1: "file",
  2: "module",
  3: "namespace",
  4: "package",
  5: "class",
  6: "method",
  7: "property",
  8: "field",
  9: "constructor",
  10: "enum",
  11: "interface",
  12: "function",
  13: "var",
  14: "const",
  15: "string",
  16: "number",
  17: "boolean",
  18: "array",
  19: "object",
  20: "key",
  21: "null",
  22: "member",
  23: "struct",
  24: "event",
  25: "operator",
  26: "type-param",
};

/** The outline as data (`ToolResult.data` of `outline`), for the shell's `groot at`. */
export interface OutlineData {
  /** Real absolute path of the file. */
  path: string;
  /** The file's lines as the server has them. */
  lines: readonly string[];
  /** Every symbol, the locals of functions kept. */
  nodes: readonly OutlineNode[];
  /** For a file of groot's own parse: the line of its first syntax error, when it has one. */
  errorLine?: number;
  /** Entry lines of the printed text (for one budget over several files). */
  entries: number;
  /** Exported top-level symbols and re-exports of the file. */
  exports: number;
  /** True when the text says that exports of the file were not read. */
  exportsUnread?: boolean;
  /** The note that tests may be missing, when the server gave no ranges for them. */
  testsNote?: string;
}

/** Label of a test entry (see `LanguageProvider.outlineTestCalls`): printed as its name alone. */
export const TEST_LABEL = "test";

/** Bodies of these hold locals, which are not part of a file's shape. */
export const HAS_LOCALS = new Set(["function", "method", "constructor", TEST_LABEL]);

/** What `toNodes` asks the provider. */
export type OutlineRules = Pick<
  LanguageProvider,
  "outlineLabel" | "outlineLocal" | "testCallback" | "interfaceHead"
>;

/** Without a provider rule, a function body shows its named inner functions and methods. */
const defaultLocal = (_: OutlineSymbol, label: string) =>
  label === "function" || label === "method";

/**
 * A line longer than this is cut before the provider's label rules see it. Hand-written code
 * stays under it, so its labels see whole lines; minified or bundled code goes over it.
 */
export const LABEL_LINE_CHARS = 4000;

const isNameChar = (c: number) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;

/**
 * The text of a name's line for the label rules: the whole line, or on a very long line the
 * `LABEL_LINE_CHARS` around the name's column. The rules run regexes per symbol; on the whole
 * line their cost is symbol count times line length (minutes for a one-line bundle). A cut in
 * a word moves to the word's end, so the cut part is not read as a keyword at a line start.
 */
export function labelLine(line: string, column: number): string {
  if (line.length <= LABEL_LINE_CHARS) return line;
  let from = Math.max(0, Math.min(column - LABEL_LINE_CHARS / 2, line.length - LABEL_LINE_CHARS));
  const to = from + LABEL_LINE_CHARS;
  while (from > 0 && from < column && isNameChar(line.charCodeAt(from - 1))) from++;
  return line.slice(from, to);
}

/** Column of `name` as a whole word at or after `from` on `line`; -1 when it is not there. */
export function nameColumn(line: string, name: string, from: number): number {
  for (let at = line.indexOf(name, from); at >= 0; at = line.indexOf(name, at + 1)) {
    if (!isNameChar(line.charCodeAt(at - 1)) && !isNameChar(line.charCodeAt(at + name.length)))
      return at;
  }
  return -1;
}

/** The lines for the label rules: each very long line cut to its first `LABEL_LINE_CHARS`. */
export function labelLines(lines: readonly string[]): readonly string[] {
  if (!lines.some((l) => l.length > LABEL_LINE_CHARS)) return lines;
  return lines.map((l) => (l.length > LABEL_LINE_CHARS ? l.slice(0, LABEL_LINE_CHARS) : l));
}

const before = (a: LspPosition, b: LspPosition) =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

const holdsTest = (s: DocumentSymbol): boolean =>
  s.children?.some((c) => c.test !== undefined || holdsTest(c)) ?? false;

const startOf = (s: DocumentSymbol | SymbolInformation) =>
  "location" in s ? s.location.range.start : s.selectionRange.start;

/** Symbols in source order: the final sort is by line only, and ts-ls sends children by name. */
const inSource = <T extends DocumentSymbol | SymbolInformation>(xs: readonly T[]): T[] =>
  [...xs].sort((a, b) => {
    const p = startOf(a);
    const q = startOf(b);
    return p.line - q.line || p.character - q.character;
  });

/**
 * Outline nodes of a documentSymbol answer. Inside a function body only what the provider's
 * `outlineLocal` keeps is listed, at any depth; `keepLocals` keeps every symbol (for `at`).
 */
export function toNodes(
  raw: readonly (DocumentSymbol | SymbolInformation)[],
  lines: readonly string[],
  rules: OutlineRules | undefined,
  keepLocals = false,
): OutlineNode[] {
  const local = rules?.outlineLocal ?? defaultLocal;
  const ruleLines = labelLines(lines);
  const make = (
    name: string,
    shown: string,
    kind: number,
    index: number,
    column: number,
    range: LspRange,
    children: readonly DocumentSymbol[],
    parent: string | undefined,
    inBody = false,
    test?: string,
  ): OutlineNode | undefined => {
    const line = labelLine(lines[index] ?? "", column);
    const sym: OutlineSymbol = { kind, name, line, lines: ruleLines, index, parent };
    const testName = test ?? rules?.testCallback?.(sym);
    const isTest = testName !== undefined;
    const custom = isTest ? TEST_LABEL : rules?.outlineLabel?.(sym);
    if (custom === null) return undefined;
    const kindLabel = custom ?? SYMBOL_KINDS[kind] ?? "symbol";
    if (inBody && !keepLocals && !isTest && !local(sym, kindLabel)) return undefined;
    const body = inBody || HAS_LOCALS.has(kindLabel);
    const head =
      kindLabel === "interface" && children.length > 0
        ? rules?.interfaceHead?.(ruleLines, index + 1, name)
        : undefined;
    const kids = inSource(children)
      .filter((c) => !head || !before(c.selectionRange.start, head.body))
      .flatMap((c) => one(c, kindLabel, body));
    // A value made by a call around one function on its line (`const X = wrap((p) => {…})`,
    // `wrap(function X…)`): the function's kept symbols are the value's own, one level up.
    // Not for `at` (keepLocals), which wants the function's own range.
    const only = kids.length === 1 ? kids[0] : undefined;
    const unwrap =
      !keepLocals &&
      !HAS_LOCALS.has(kindLabel) &&
      only?.label === "function" &&
      only.line === index + 1 &&
      (only.name === name || !PLAIN_NAME.test(only.name));
    return {
      line: index + 1,
      nameColumn: column,
      // A server may send a range that does not hold the name: widen it.
      startLine: Math.min(range.start.line, index) + 1,
      endLine: Math.max(range.end.line, index) + 1,
      label: kindLabel,
      name: testName ?? shown,
      children: unwrap ? only.children : kids,
    };
  };
  const one = (s: DocumentSymbol, parent?: string, inBody = false): OutlineNode[] => {
    // A callback around tests (`rows.forEach() callback`) gives its place to what it holds.
    const around = !keepLocals && s.test === undefined && holdsTest(s);
    const lifted = () => inSource(s.children ?? []).flatMap((c) => one(c, "function", true));
    if (around && !PLAIN_NAME.test(s.name)) return lifted();
    const n = make(
      s.name,
      s.name,
      s.kind,
      s.selectionRange.start.line,
      s.selectionRange.start.character,
      s.range ?? s.selectionRange,
      s.children ?? [],
      parent,
      inBody,
      s.test,
    );
    return n ? [n] : around ? lifted() : [];
  };
  // A flat answer (SymbolInformation) has no tree: every symbol is top level.
  const nodes = inSource(raw).flatMap((s) => {
    if ("location" in s) {
      const shown = s.containerName ? `${s.containerName}.${s.name}` : s.name;
      const n = make(
        s.name,
        shown,
        s.kind,
        s.location.range.start.line,
        s.location.range.start.character,
        s.location.range,
        [],
        undefined,
      );
      return n ? [n] : [];
    }
    return one(s);
  });
  const sort = (xs: OutlineNode[]): OutlineNode[] =>
    xs.map((x) => ({ ...x, children: sort([...x.children]) })).sort((a, b) => a.line - b.line);
  return keepLocals ? sort(nodes) : groupProperties(sort(nodes));
}

/** More properties than this right under a variable are one outline entry (as CSS does). */
const MAX_PROPERTIES = 10;
const VARIABLE_LABELS = new Set(["const", "let", "var"]);

/**
 * The outline: more than `MAX_PROPERTIES` properties right under a variable (a style sheet, a
 * config object) become one entry that holds them (`733-795  24 properties`), listed under it
 * at a larger depth. Members of a type, class or interface stay: they are its content.
 */
function groupProperties(nodes: readonly OutlineNode[]): OutlineNode[] {
  return nodes.map((n) => {
    const children = groupProperties(n.children);
    const props = children.filter((c) => c.label === "property");
    if (!VARIABLE_LABELS.has(n.label) || props.length <= MAX_PROPERTIES) return { ...n, children };
    const first = props[0] as OutlineNode;
    const group: OutlineNode = {
      line: first.line,
      startLine: first.startLine,
      endLine: Math.max(...props.map((p) => p.endLine)),
      label: "",
      name: `${props.length} properties`,
      children: props,
    };
    const rest = children.flatMap((c) =>
      c === first ? [group] : c.label === "property" ? [] : [c],
    );
    return { ...n, children: rest };
  });
}

/** Longest re-export statement shown; a longer one is cut with `…`. */
const REEXPORT_MAX = 120;
const cut = (text: string) =>
  text.length > REEXPORT_MAX ? `${text.slice(0, REEXPORT_MAX)}…` : text;

/** Whether the node's name is in the range. */
const namedIn = (n: OutlineNode, { start, end }: SourceRange) => {
  const name = { line: n.line - 1, character: n.nameColumn ?? 0 };
  return !before(name, start) && before(name, end);
};

/**
 * Top-level nodes with the provider's export data: exported symbols marked, the servers' own
 * symbols on export statements left out (they differ per server), re-exports added as entries.
 */
export function withExports(
  nodes: readonly OutlineNode[],
  exp: OutlineExports | undefined,
): OutlineNode[] {
  if (!exp) return [...nodes];
  const used = new Set<OutlineExports["named"][number]>();
  const marked = nodes
    .filter((n) => !exp.statements.some((r) => namedIn(n, r)))
    .map((n): OutlineNode => {
      const own = exp.declared.find((d) => namedIn(n, d.range));
      if (own) return { ...n, exported: own.isDefault ? "default" : "export" };
      const named = exp.named.find((x) => x.name === n.name);
      if (!named) return n;
      used.add(named);
      // A symbol the server named for an anonymous default: shown as the statement, as written.
      if (named.text !== undefined) return { ...n, label: REEXPORT_LABEL, name: cut(named.text) };
      return {
        ...n,
        exported: named.isDefault ? "default" : "export",
        ...(named.alias ? { alias: named.alias } : {}),
      };
    });
  const entry = (line: number, endLine: number, text: string): OutlineNode => ({
    line: line + 1,
    startLine: line + 1,
    endLine: endLine + 1,
    label: REEXPORT_LABEL,
    name: cut(text),
    children: [],
  });
  const reexports = exp.reexports.map((r) => entry(r.line, r.endLine, r.text));
  // A name with no top-level symbol (an import exported again, an expression): an entry of its own.
  const others = exp.named
    .filter((x) => !used.has(x))
    .map((x) =>
      entry(
        x.line,
        x.line,
        x.text ??
          (x.isDefault ? `default ${x.name}` : x.alias ? `${x.name} as ${x.alias}` : x.name),
      ),
    );
  return [...marked, ...reexports, ...others].sort((a, b) => a.line - b.line);
}

/** Nodes of groot's own parse as outline nodes: no label, the name is the whole entry. */
const fromStructure = (nodes: readonly StructureNode[]): OutlineNode[] =>
  nodes.map((n) => ({
    line: n.line,
    startLine: n.startLine,
    endLine: n.endLine,
    startColumn: n.startColumn,
    endColumn: n.endColumn,
    label: "",
    name: n.name,
    children: fromStructure(n.children),
  }));

/** Depth of an outline when none is asked for. */
export const OUTLINE_DEFAULT_DEPTH = 2;

export const outlineTool: ToolSpec = {
  name: "outline",
  // documentSymbol needs only the file: measured equal without the readiness wait.
  readiness: "file",
  args: [
    fileArg,
    {
      name: "depth",
      flag: "depth",
      type: "integer",
      // No default: without one, test entries are listed at any depth (see `testsAnyDepth`).
      min: 1,
      max: OUTLINE_MAX_DEPTH,
    },
    { name: "exports", flag: "exports", type: "boolean", default: false },
  ],
  async run(ctx, args) {
    const asked = args.depth as number | undefined;
    const depth = asked ?? OUTLINE_DEFAULT_DEPTH;
    const exportsOnly = args.exports === true;
    // A file only groot's own parser reads (CSS, HTML, JSON): no server.
    const parsed = await ctx.structure(args.file as string);
    if (parsed) {
      const file = displayPath(ctx.base(await ctx.realpath(ctx.root)), parsed.path);
      if ("refused" in parsed)
        return { text: structureRefused(file, parsed.refused), isError: true };
      const nodes = fromStructure(parsed.outline.nodes);
      const { places, errorLine } = parsed.outline;
      const out = outlineText({
        file,
        nodes,
        depth,
        exportsOnly,
        ...(errorLine === undefined ? {} : { notes: [parseErrorNote(errorLine)] }),
      });
      return {
        text: out.text,
        data: {
          path: parsed.path,
          lines: splitLines(parsed.text),
          nodes: places ? fromStructure(places) : nodes,
          ...(errorLine === undefined ? {} : { errorLine }),
          entries: out.entries,
          exports: 0,
        } satisfies OutlineData,
      };
    }
    const server = await ctx.server(args.file as string);
    if (!server.handle.caps.documentSymbol)
      return { text: "this language server has no outline support; read the file", isError: true };
    const uri = ctx.toFileUri(server.path);
    const symbols = await server.handle.request<(DocumentSymbol | SymbolInformation)[] | null>(
      "textDocument/documentSymbol",
      { textDocument: { uri } },
      ctx.signal,
    );
    const lines = splitLines(server.text);
    const { outlineTestCalls: testRules, outlineExports: exportRules } = server.provider;
    const testPlaces = testRules?.find(lines) ?? [];
    const exportPlaces = exportRules?.find(lines) ?? [];
    const places = [...testPlaces, ...exportPlaces];
    // An outline with a note is better than none, so a timeout is a missing answer here.
    const chains = await rangesAt(ctx, server.handle, uri, places).catch((e: unknown) => {
      if (!(e instanceof RequestTimeoutError)) throw e;
      return places.map((): RangeChain => undefined);
    });
    const testChains = chains.slice(0, testPlaces.length);
    const exportChains = chains.slice(testPlaces.length);
    const testFile = isTestFile(server.provider, server.handle.root, server.path);
    const calls = testRules?.read(
      lines,
      testPlaces.map((at, i) => ({ at, ranges: testChains[i] })),
      testFile,
    );
    const withTests = withTestCalls(symbols ?? [], calls ?? []);
    const raw = withTests ?? symbols ?? [];
    const unreadTests = linesWithoutRanges(testPlaces, withTests ? testChains : []);
    const unreadExports = linesWithoutRanges(exportPlaces, exportChains);
    const testsNote = unreadTests.length > 0 ? noRangesNote("tests", unreadTests) : undefined;
    const notes = [
      ...(testsNote !== undefined && !exportsOnly ? [testsNote] : []),
      ...(unreadExports.length > 0 ? [noRangesNote("exports", unreadExports)] : []),
    ];
    const exp = exportRules?.read(
      lines,
      exportPlaces.map((at, i) => ({ at, ranges: exportChains[i] })),
    );
    // Every test is a call with a range now: a callback that is left has no title.
    const rules: OutlineRules = { ...server.provider };
    if (unreadTests.length === 0) delete rules.testCallback;
    const nodes = withExports(toNodes(raw, lines, rules), exp);
    let all: OutlineNode[] | undefined;
    const out = outlineText({
      file: displayPath(ctx.base(server.handle.root), server.path),
      nodes,
      depth,
      // A depth asked for to see more (the `--depth N` hint) keeps every test entry.
      testsAnyDepth: asked === undefined || asked >= OUTLINE_DEFAULT_DEPTH,
      exportsOnly,
      exportsUnread: exp?.unread,
      exportsUnsure: unreadExports.length > 0,
      notes: trailer(notes, server.warmingMs, ctx.oneShot),
    });
    return {
      text: out.text,
      data: {
        path: server.path,
        lines,
        entries: out.entries,
        exports: nodes.filter((n) => n.exported !== undefined || n.label === REEXPORT_LABEL).length,
        ...(exp?.unread || unreadExports.length > 0 ? { exportsUnread: true } : {}),
        ...(testsNote === undefined ? {} : { testsNote }),
        // Built on first read: a caller that reads only the text pays nothing for locals.
        get nodes() {
          all ??= withExports(toNodes(raw, lines, rules, true), exp);
          return all;
        },
      } satisfies OutlineData,
    };
  },
};
