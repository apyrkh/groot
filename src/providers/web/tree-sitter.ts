// The tree-sitter parser (WASM) and the bundled grammars of the structure-only languages.
// Loaded on the first structure call only: a TS/JS call never imports `web-tree-sitter`.
import type { Node, Parser } from "web-tree-sitter";
import type { Runtime } from "../../runtime";
import type { EngineLocation, StructureNode, StructureOutline, StructureProvider } from "../types";

/** A grammar file in `grammars/` of the package, and the npm package it was copied from. */
export interface Grammar {
  file: string;
  package: string;
  version: string;
}

type TreeSitter = typeof import("web-tree-sitter");

let module: Promise<TreeSitter> | undefined;
const parsers = new Map<string, Promise<Parser>>();

const grammarRel = (g: Grammar) => `grammars/${g.file}`;

/** True once a call has loaded the parser (tests: a TS call must not). */
export const treeSitterLoaded = (): boolean => module !== undefined;

/** The parser module, initialised once; a failed init is tried again by the next call. */
function loadModule(): Promise<TreeSitter> {
  if (!module) {
    const m = import("web-tree-sitter").then(async (ts) => {
      await ts.Parser.init();
      return ts;
    });
    // Only a failed import or init resets the module: a second init would swap the WASM
    // memory under the parsers already made.
    m.catch(() => {
      if (module === m) module = undefined;
    });
    module = m;
  }
  return module;
}

function loadParser(runtime: Runtime, g: Grammar): Promise<Parser> {
  let p = parsers.get(g.file);
  if (!p) {
    p = (async () => {
      const m = await loadModule();
      const path = runtime.packageFile(grammarRel(g));
      if (!path) throw new Error(`the grammar ${grammarRel(g)} is missing from the groot package`);
      const parser = new m.Parser();
      parser.setLanguage(await m.Language.load(path));
      return parser;
    })();
    // A failed load is tried again by the next call.
    p.catch(() => parsers.delete(g.file));
    parsers.set(g.file, p);
  }
  return p;
}

/** Parses `text` and runs `walk` on the root node; the tree is freed after. */
export async function parseWith<T>(
  runtime: Runtime,
  g: Grammar,
  text: string,
  walk: (root: Node) => T,
): Promise<T> {
  const parser = await loadParser(runtime, g);
  const tree = parser.parse(text);
  if (!tree) throw new Error(`the ${g.package} parser gave no tree`);
  try {
    return walk(tree.rootNode);
  } finally {
    tree.delete();
  }
}

/** A structure node for a syntax node, with 1-based lines. */
export function place(name: string, n: Node, children: StructureNode[] = []): StructureNode {
  const startLine = n.startPosition.row + 1;
  // A node that ends at column 0 ends on the line before (its last line break).
  const end = n.endPosition;
  const lineBreak = end.column === 0 && end.row > n.startPosition.row;
  const endLine = lineBreak ? end.row : end.row + 1;
  const endColumn = lineBreak ? Number.MAX_SAFE_INTEGER : end.column;
  const startColumn = n.startPosition.column;
  return { name, line: startLine, startLine, endLine, startColumn, endColumn, children };
}

/** Whitespace collapsed, cut at `max` characters with `…`. */
export function oneLine(text: string, max = 80): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

/**
 * 1-based line of the first error or missing node under `n` that `harmless` does not accept;
 * undefined without one.
 */
export function firstErrorLine(n: Node, harmless?: (error: Node) => boolean): number | undefined {
  if (n.isError || n.isMissing) return harmless?.(n) ? undefined : n.startPosition.row + 1;
  if (!n.hasError) return undefined;
  for (const c of n.children) {
    const line = c ? firstErrorLine(c, harmless) : undefined;
    if (line !== undefined) return line;
  }
  return undefined;
}

/** A structure provider whose files one bundled grammar parses. */
export function treeSitterProvider<C = undefined>(spec: {
  id: string;
  label: string;
  extensions: readonly string[];
  grammar: Grammar;
  /** The text the grammar gets, and what the walk needs to know of the source. Default: the text. */
  prepare?(text: string): { parsed: string; context: C };
  walk(root: Node, context: C): StructureOutline;
  /** True for a parse error that cannot change the outline (no `errorLine` for it). */
  harmlessError?(error: Node): boolean;
}): StructureProvider {
  const { grammar } = spec;
  return {
    id: spec.id,
    label: spec.label,
    extensions: spec.extensions,
    locate(runtime): EngineLocation & { name: string } {
      const name = grammar.package;
      const path = runtime.packageFile(grammarRel(grammar));
      return path
        ? { name, found: true, source: "bundled", path, detail: grammar.version }
        : { name, found: false, checked: [grammarRel(grammar)] };
    },
    outline: (text, runtime) => {
      const { parsed, context } = spec.prepare?.(text) ?? { parsed: text, context: undefined as C };
      return parseWith(runtime, grammar, parsed, (root) => {
        const outline = spec.walk(root, context);
        const errorLine = firstErrorLine(root, spec.harmlessError);
        return errorLine === undefined ? outline : { ...outline, errorLine };
      });
    },
  };
}
