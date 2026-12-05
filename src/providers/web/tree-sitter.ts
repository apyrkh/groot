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

function loadParser(runtime: Runtime, g: Grammar): Promise<Parser> {
  let p = parsers.get(g.file);
  if (!p) {
    p = (async () => {
      module ??= import("web-tree-sitter").then(async (m) => {
        await m.Parser.init();
        return m;
      });
      const m = await module;
      const path = runtime.packageFile(grammarRel(g));
      if (!path) throw new Error(`the grammar ${grammarRel(g)} is missing from the groot package`);
      const parser = new m.Parser();
      parser.setLanguage(await m.Language.load(path));
      return parser;
    })();
    // A failed load is tried again by the next call.
    p.catch(() => {
      parsers.delete(g.file);
      module = undefined;
    });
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
  const endLine = Math.max(startLine, end.column === 0 ? end.row : end.row + 1);
  return { name, line: startLine, startLine, endLine, children };
}

/** Whitespace collapsed, cut at `max` characters with `…`. */
export function oneLine(text: string, max = 80): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

/** A structure provider whose files one bundled grammar parses. */
export function treeSitterProvider(spec: {
  id: string;
  label: string;
  extensions: readonly string[];
  grammar: Grammar;
  walk(root: Node): StructureOutline;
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
    outline: (text, runtime) => parseWith(runtime, grammar, text, spec.walk),
  };
}
