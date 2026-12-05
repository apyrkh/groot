// `groot at <file>:<line>`: the symbol around a line, from the server's document symbols.
import type { OutlineNode } from "../tools/format/outline";
import { HAS_LOCALS } from "../tools/outline";

/** Labels of symbols whose value members (fields, properties) are symbols of their own. */
const TYPE_LIKE = new Set(["class", "interface", "type", "enum", "namespace", "module", "struct"]);

/** A server's name for a symbol without one (`<function>`, `<class>`). */
const ANONYMOUS = /^<.*>$/;

/** A value: neither callable nor a type (a variable, a property, a field). */
const isValue = (label: string) =>
  !HAS_LOCALS.has(label) && label !== "function" && !TYPE_LIKE.has(label);

/**
 * True when the symbol can be an answer: it has a name, and it is not a value inside a
 * function or a value (a local, or a property of an object literal). A top-level variable and
 * a field of a class count.
 */
function counts(n: OutlineNode, parent: string | undefined): boolean {
  // A node of groot's own parse (no label) is a place by construction.
  if (n.label === "") return true;
  if (ANONYMOUS.test(n.name)) return false;
  return !isValue(n.label) || parent === undefined || TYPE_LIKE.has(parent);
}

const span = (n: OutlineNode) => n.endLine - n.startLine;

export interface Enclosing {
  symbol: OutlineNode;
  /** The next symbol that counts around it; undefined at the top level. */
  parent?: OutlineNode;
}

/**
 * The smallest symbol that counts and holds the 1-based line, and the next one around it.
 * Among overlapping siblings the smallest range wins. Undefined when no symbol holds the line.
 */
export function enclosingSymbol(
  nodes: readonly OutlineNode[],
  line: number,
): Enclosing | undefined {
  const chain: OutlineNode[] = [];
  let parent: string | undefined;
  let level = nodes;
  for (;;) {
    let best: OutlineNode | undefined;
    for (const n of level)
      if (n.startLine <= line && line <= n.endLine && (!best || span(n) < span(best))) best = n;
    if (!best) break;
    if (counts(best, parent)) chain.push(best);
    parent = best.label;
    level = best.children;
  }
  const symbol = chain.at(-1);
  if (!symbol) return undefined;
  const around = chain.at(-2);
  return around ? { symbol, parent: around } : { symbol };
}
