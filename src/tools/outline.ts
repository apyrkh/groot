import { fileArg } from "../core/args";
import { splitLines } from "../core/position";
import type { ToolSpec } from "../core/tool-core";
import type { LanguageProvider } from "../providers/types";
import type { LspRange } from "./common";
import { formatOutline, type OutlineNode } from "./format/outline";
import { displayPath, trailer } from "./format/shared";

interface DocumentSymbol {
  name: string;
  kind: number;
  selectionRange: LspRange;
  children?: DocumentSymbol[];
}
interface SymbolInformation {
  name: string;
  kind: number;
  containerName?: string;
  location: { range: LspRange };
}

/** LSP SymbolKind names. */
const KINDS: Record<number, string> = {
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

/** Bodies of these hold locals, which are not part of a file's shape. */
const HAS_LOCALS = new Set(["function", "method", "constructor"]);

type Labeler = NonNullable<LanguageProvider["outlineLabel"]>;

function toNodes(
  raw: readonly (DocumentSymbol | SymbolInformation)[],
  lines: readonly string[],
  label: Labeler | undefined,
): OutlineNode[] {
  const make = (
    name: string,
    kind: number,
    line0: number,
    children: readonly DocumentSymbol[],
  ): OutlineNode | undefined => {
    const text = lines[line0] ?? "";
    const custom = label?.({ kind, name, line: text });
    if (custom === null) return undefined;
    const kindLabel = custom ?? KINDS[kind] ?? "symbol";
    return {
      line: line0 + 1,
      label: kindLabel,
      name,
      children: HAS_LOCALS.has(kindLabel)
        ? []
        : children.flatMap((c) => one(c, kindLabel === "enum")),
    };
  };
  const one = (s: DocumentSymbol, inEnum = false): OutlineNode[] => {
    const n = make(s.name, s.kind, s.selectionRange.start.line, s.children ?? []);
    // Servers give enum members the kind of a constant.
    if (n && inEnum && (n.label === "const" || n.label === "var")) n.label = "member";
    return n ? [n] : [];
  };
  // A flat answer (SymbolInformation) has no tree: every symbol is top level.
  const nodes = raw.flatMap((s) => {
    if ("location" in s) {
      const name = s.containerName ? `${s.containerName}.${s.name}` : s.name;
      const n = make(name, s.kind, s.location.range.start.line, []);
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
  description: "Symbols of one file with line numbers: a cheap map before a Read.",
  args: [
    fileArg,
    {
      name: "depth",
      type: "integer",
      default: 2,
      min: 1,
      max: 6,
      description: "Nesting levels (1 = top level only)",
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
    const nodes = toNodes(raw ?? [], splitLines(server.text), server.provider.outlineLabel);
    return {
      text: formatOutline({
        file: displayPath(server.handle.root, server.path),
        nodes,
        depth: args.depth as number,
        notes: trailer([], server.warmingMs),
      }),
    };
  },
};
