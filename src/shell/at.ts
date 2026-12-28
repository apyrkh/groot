// `groot at <file>:<line>`: the symbol around a line, from the server's document symbols.
import type { OutlineNode } from "../tools/format/outline";
import { PLAIN_NAME } from "../tools/common";
import { HAS_LOCALS, TEST_LABEL } from "../tools/outline";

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
  /**
   * The next symbol that counts around it, for a test the next test or name: a loop around it
   * (`rows.forEach() callback`) says nothing. Undefined at the top level.
   */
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
  const around = chain
    .slice(0, -1)
    .findLast(
      (n) => symbol.label !== TEST_LABEL || n.label === TEST_LABEL || PLAIN_NAME.test(n.name),
    );
  return around ? { symbol, parent: around } : { symbol };
}

/** Lines shown before and after an asked line in a window. */
export const WINDOW_AROUND = 20;
/** Most lines of the inner block that a window grows to hold. */
export const WINDOW_BLOCK_MAX = 80;
/** Most lines of a symbol's head (its first line to the line of its name). */
const HEAD_MAX = 3;

/** 1-based, inclusive line ranges. */
export type LineRange = readonly [from: number, to: number];

const size = (r: LineRange) => r[1] - r[0] + 1;

/** The largest node below `nodes` (any depth) that holds the line and has at most `max` lines. */
function largestBlock(
  nodes: readonly OutlineNode[],
  line: number,
  max: number,
): LineRange | undefined {
  let best: LineRange | undefined;
  const walk = (xs: readonly OutlineNode[]) => {
    for (const n of xs) {
      if (line < n.startLine || line > n.endLine) continue;
      const r: LineRange = [n.startLine, n.endLine];
      if (size(r) <= max && (!best || size(r) > size(best))) best = r;
      walk(n.children);
    }
  };
  walk(nodes);
  return best;
}

/**
 * The parts of a long symbol that `groot at` shows: for each asked line, the lines around it,
 * grown to hold the largest inner node of at most `WINDOW_BLOCK_MAX` lines that holds the line
 * (that node alone when the grown window is over the limit); the symbol's head (first line to the
 * name line); parts that overlap or touch merged, in order.
 */
export function atWindows(symbol: OutlineNode, asked: readonly number[]): LineRange[] {
  const first = symbol.startLine;
  const last = Math.max(symbol.startLine, symbol.endLine);
  const parts: LineRange[] = [[first, Math.min(symbol.line, first + HEAD_MAX - 1)]];
  for (const line of asked) {
    let w: LineRange = [
      Math.max(first, line - WINDOW_AROUND),
      Math.min(last, line + WINDOW_AROUND),
    ];
    const block = largestBlock(symbol.children, line, WINDOW_BLOCK_MAX);
    if (block && (block[0] < w[0] || block[1] > w[1])) {
      w = [Math.min(w[0], block[0]), Math.max(w[1], block[1])];
      if (size(w) > WINDOW_BLOCK_MAX) w = block;
    }
    parts.push(w);
  }
  parts.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of parts) {
    const prev = merged.at(-1);
    if (prev && a <= prev[1] + 1) prev[1] = Math.max(prev[1], b);
    else merged.push([a, b]);
  }
  return merged;
}
