// CSS structure: rules, at-rules (parents of their block), custom properties. No other
// declarations, no keyframe steps.
import type { Node } from "web-tree-sitter";
import type { StructureNode } from "../types";
import { oneLine, place, treeSitterProvider } from "./tree-sitter";

/** The body of an at-rule: what it holds, listed under it. */
const BODIES = new Set(["block", "keyframe_block_list"]);
/** More custom properties than this in one block are one outline line (all are still places). */
const MAX_CUSTOM_PROPERTIES = 10;
/** At-rules whose prelude the grammar parses itself; every other prelude is masked (see `mask`). */
const PARSED_PRELUDE = /^(import|media|charset|namespace|supports|scope|(-[a-z]+-)?keyframes)$/i;

const isAtRule = (n: Node) => n.type === "at_rule" || n.type.endsWith("_statement");

/** The at-rule's text before its body (or all of it), without the final `;`. */
function atRuleName(n: Node, body: Node | undefined): string {
  const text = n.text;
  const head = body ? text.slice(0, text.length - body.text.length) : text;
  return oneLine(head.replace(/;\s*$/, ""));
}

/** Index after a string that starts at `i` (a CSS string ends at its quote or its line). */
function stringEnd(text: string, i: number): number {
  const quote = text[i];
  let j = i + 1;
  while (j < text.length && text[j] !== quote && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
  return Math.min(j + 1, text.length);
}

/** Index of the `{`, `;` or `}` that ends an at-rule's prelude from `i`, outside strings and parentheses. */
function preludeEnd(text: string, i: number): number {
  let depth = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    if (ch === '"' || ch === "'") {
      i = stringEnd(text, i);
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (ch === "{" || ch === ";" || ch === "}")) return i;
    i++;
  }
  return i;
}

/**
 * The text to parse, and the names of the at-rules masked in it by start index. The grammar
 * knows a few at-rules; on the preludes of others (Tailwind's `@plugin "x";`, `@source
 * inline("{a,b}");`, `@custom-variant dark (&:where(.dark *));`) it can break, and an open
 * string can then swallow the rest of the file. So the prelude of every at-rule it does not
 * parse is replaced by spaces (lines and columns stay), and the name comes from the source.
 */
function mask(text: string): { parsed: string; context: Map<number, string> } {
  const names = new Map<number, string>();
  const out: string[] = [];
  let from = 0;
  let statementStart = true;
  let i = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = stringEnd(text, i);
      statementStart = false;
      continue;
    }
    if (ch === "@" && statementStart) {
      const keyword = /^@([\w-]+)/.exec(text.slice(i, i + 64));
      const word = keyword?.[1];
      if (keyword && word && !PARSED_PRELUDE.test(word)) {
        const start = i + keyword[0].length;
        const end = preludeEnd(text, start);
        names.set(i, oneLine(text.slice(i, end)));
        out.push(text.slice(from, start), text.slice(start, end).replace(/[^\r\n]/g, " "));
        from = end;
        i = end;
        continue;
      }
    }
    if (ch === ";" || ch === "{" || ch === "}") statementStart = true;
    else if (!/\s/.test(ch)) statementStart = false;
    i++;
  }
  out.push(text.slice(from));
  return { parsed: out.join(""), context: names };
}

function walk(container: Node, top: boolean, names: Map<number, string>): StructureNode[] {
  const out: StructureNode[] = [];
  for (const c of container.namedChildren) {
    if (c.type === "ERROR") {
      // Recovered rules inside a parse error are still rules.
      out.push(...walk(c, top, names));
    } else if (c.type === "rule_set") {
      const selectors = c.namedChildren.find((x) => x.type === "selectors");
      const block = c.namedChildren.find((x) => x.type === "block");
      if (selectors)
        out.push(place(oneLine(selectors.text), c, block ? walk(block, false, names) : []));
    } else if (c.type === "declaration") {
      const prop = c.namedChildren.find((x) => x.type === "property_name");
      // The name as written: the grammar's name of `--color-*: initial` (Tailwind) is `--`.
      if (prop?.text.startsWith("--"))
        out.push(place(c.text.split(":")[0]?.trim() ?? prop.text, c));
    } else if (isAtRule(c)) {
      const last = c.namedChildren.at(-1);
      const body = last && BODIES.has(last.type) ? last : undefined;
      // An at-rule without a body inside a rule (`@apply`) is a declaration, not structure.
      if (!body && !top) continue;
      const kids = body?.type === "block" ? walk(body, false, names) : [];
      out.push(place(names.get(c.startIndex) ?? atRuleName(c, body), c, kids));
    }
  }
  return out;
}

const isCustomProperty = (n: StructureNode) => n.name.startsWith("--");

/**
 * The outline: more than `MAX_CUSTOM_PROPERTIES` custom properties of one block become one entry
 * that holds them (`4  98 custom properties (lines 4-101)`), listed under it at a larger depth.
 */
function collapse(nodes: readonly StructureNode[]): StructureNode[] {
  const kept = nodes.map((n) =>
    isCustomProperty(n) ? n : { ...n, children: collapse(n.children) },
  );
  const props = nodes.filter(isCustomProperty);
  if (props.length <= MAX_CUSTOM_PROPERTIES) return kept;
  const first = props[0] as StructureNode;
  const last = props.at(-1) as StructureNode;
  const summary: StructureNode = {
    name: `${props.length} custom properties (lines ${first.startLine}-${last.endLine})`,
    line: first.line,
    startLine: first.startLine,
    endLine: last.endLine,
    startColumn: first.startColumn,
    endColumn: last.endColumn,
    children: props,
  };
  return kept.flatMap((n) => (n === first ? [summary] : isCustomProperty(n) ? [] : [n]));
}

export const cssProvider = treeSitterProvider({
  id: "css",
  label: "CSS",
  extensions: [".css"],
  grammar: { file: "tree-sitter-css.wasm", package: "tree-sitter-css", version: "0.25.0" },
  prepare: mask,
  // Errors inside a whole statement lose no entry: an at-rule prelude (Tailwind's `@import "x"
  // source(…)`; at-rules are named from the source), a declaration (`--*: initial`), a keyframe
  // step (`16.4%`). A missing `}` is never harmless.
  harmlessError: (error) => {
    if (error.isMissing) return false;
    for (let p = error.parent; p; p = p.parent) {
      if (p.type === "keyframe_block" || p.type === "declaration") return true;
      if (BODIES.has(p.type)) return false;
      if (isAtRule(p)) return true;
    }
    return false;
  },
  walk: (root, names) => {
    const places = walk(root, true, names);
    return { nodes: collapse(places), places };
  },
});
