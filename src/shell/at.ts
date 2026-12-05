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

/** True when the node holds the line, and the 0-based column when both are known. */
function holds(n: OutlineNode, line: number, column: number | undefined): boolean {
  if (line < n.startLine || line > n.endLine) return false;
  if (column === undefined || n.startColumn === undefined || n.endColumn === undefined) return true;
  return (
    (line > n.startLine || column >= n.startColumn) && (line < n.endLine || column < n.endColumn)
  );
}

/** True when `n` is a smaller answer than `best`: fewer lines, or on a tie of nodes with columns, inner. */
function smaller(n: OutlineNode, best: OutlineNode, column: number | undefined): boolean {
  if (span(n) !== span(best)) return span(n) < span(best);
  if (column === undefined || n.startColumn === undefined || best.startColumn === undefined)
    return false;
  return (
    n.startLine > best.startLine ||
    (n.startLine === best.startLine && n.startColumn > best.startColumn)
  );
}

export interface Enclosing {
  symbol: OutlineNode;
  /** The next symbol that counts around it; undefined at the top level. */
  parent?: OutlineNode;
}

/**
 * The smallest symbol that counts and holds the 1-based line, and the next one around it.
 * Among overlapping siblings the smallest range wins. With a 0-based `column` (a grep match),
 * nodes that know their columns must hold that column too. Undefined when no symbol holds it.
 */
export function enclosingSymbol(
  nodes: readonly OutlineNode[],
  line: number,
  column?: number,
): Enclosing | undefined {
  const chain: OutlineNode[] = [];
  let parent: string | undefined;
  let level = nodes;
  for (;;) {
    let best: OutlineNode | undefined;
    for (const n of level)
      if (holds(n, line, column) && (!best || smaller(n, best, column))) best = n;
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
