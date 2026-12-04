import { fileArg } from "../core/args";
import { splitLines } from "../core/position";
import type { ToolSpec } from "../core/tool-core";
import type { LanguageProvider } from "../providers/types";
import type { LspRange } from "./common";
import { formatOutline, OUTLINE_MAX_DEPTH, type OutlineNode } from "./format/outline";
import { displayPath, trailer } from "./format/shared";

export interface DocumentSymbol {
  name: string;
  kind: number;
  range: LspRange;
  selectionRange: LspRange;
  children?: DocumentSymbol[];
}
export interface SymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location: { range: LspRange };
}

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
}

/** Bodies of these hold locals, which are not part of a file's shape. */
export const HAS_LOCALS = new Set(["function", "method", "constructor"]);

type Labeler = NonNullable<LanguageProvider["outlineLabel"]>;

export function toNodes(
  raw: readonly (DocumentSymbol | SymbolInformation)[],
  lines: readonly string[],
  label: Labeler | undefined,
  keepLocals = false,
): OutlineNode[] {
  const make = (
    name: string,
    shown: string,
    kind: number,
    index: number,
    range: LspRange,
    children: readonly DocumentSymbol[],
    parent: string | undefined,
  ): OutlineNode | undefined => {
    const line = lines[index] ?? "";
    const custom = label?.({ kind, name, line, lines, index, parent });
    if (custom === null) return undefined;
    const kindLabel = custom ?? SYMBOL_KINDS[kind] ?? "symbol";
    return {
      line: index + 1,
      // A server may send a range that does not hold the name: widen it.
      startLine: Math.min(range.start.line, index) + 1,
      endLine: Math.max(range.end.line, index) + 1,
      label: kindLabel,
      name: shown,
      children:
        HAS_LOCALS.has(kindLabel) && !keepLocals ? [] : children.flatMap((c) => one(c, kindLabel)),
    };
  };
  const one = (s: DocumentSymbol, parent?: string): OutlineNode[] => {
    const n = make(
      s.name,
      s.name,
      s.kind,
      s.selectionRange.start.line,
      s.range ?? s.selectionRange,
      s.children ?? [],
      parent,
    );
    return n ? [n] : [];
  };
  // A flat answer (SymbolInformation) has no tree: every symbol is top level.
  const nodes = raw.flatMap((s) => {
    if ("location" in s) {
      const shown = s.containerName ? `${s.containerName}.${s.name}` : s.name;
      const n = make(
        s.name,
        shown,
        s.kind,
        s.location.range.start.line,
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
  return sort(nodes);
}

export const outlineTool: ToolSpec = {
  name: "outline",
  description: "Symbols of a file with line numbers: a cheap map before Read.",
  // documentSymbol needs only the file: measured equal without the readiness wait.
  readiness: "file",
  args: [
    fileArg,
    {
      name: "depth",
      type: "integer",
      default: 2,
      min: 1,
      max: OUTLINE_MAX_DEPTH,
      description: "Nesting levels",
    },
  ],
  async run(ctx, args) {
    const server = await ctx.server(args.file as string);
    if (!server.handle.caps.documentSymbol)
      return { text: "this language server has no outline support; use Read", isError: true };
    const raw = await server.handle.request<(DocumentSymbol | SymbolInformation)[] | null>(
      "textDocument/documentSymbol",
      { textDocument: { uri: ctx.toFileUri(server.path) } },
      ctx.signal,
    );
    const lines = splitLines(server.text);
    const nodes = toNodes(raw ?? [], lines, server.provider.outlineLabel);
    let all: OutlineNode[] | undefined;
    return {
      text: formatOutline({
        file: displayPath(server.handle.root, server.path),
        nodes,
        depth: args.depth as number,
        notes: trailer([], server.warmingMs),
      }),
      data: {
        path: server.path,
        lines,
        // Built on first read: the MCP server never reads data, so it pays nothing for locals.
        get nodes() {
          all ??= toNodes(raw ?? [], lines, server.provider.outlineLabel, true);
          return all;
        },
      } satisfies OutlineData,
    };
  },
};
