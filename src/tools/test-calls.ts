// Test calls that the server lists without a name or not at all (a table of cases, a
// condition), added to its document symbols with the exact ranges the server gives.
import type { LanguageProvider } from "../providers/types";
import {
  type DocumentSymbol,
  type LspPosition,
  type LspRange,
  PLAIN_NAME,
  type SymbolInformation,
} from "./common";
import type { RangeChain } from "./ranges";

interface TestCall {
  name: string;
  range: LspRange;
  /** The call's callee with its table: symbols in it are no part of the test. */
  callee: LspRange;
}

const FUNCTION_KIND = 12;

const before = (a: LspPosition, b: LspPosition) =>
  a.line < b.line || (a.line === b.line && a.character <= b.character);
const inside = (inner: LspRange, outer: LspRange) =>
  before(outer.start, inner.start) && before(inner.end, outer.end);

function textIn(lines: readonly string[], r: LspRange): string {
  const part = lines.slice(r.start.line, r.end.line + 1);
  const last = part.length - 1;
  // The end first: on one line both cuts are on the same string.
  part[last] = (part[last] ?? "").slice(0, r.end.character);
  part[0] = (part[0] ?? "").slice(r.start.character);
  return part.join("\n");
}

/** `symbols` with the call at the depth where it belongs, holding the symbols inside it. */
function place(symbols: readonly DocumentSymbol[], call: TestCall): DocumentSymbol[] {
  const holder = symbols.find((s) => inside(call.range, s.range));
  if (holder)
    return symbols.map((s) =>
      s === holder ? { ...s, children: place(s.children ?? [], call) } : s,
    );
  const own = symbols.filter((s) => inside(s.range, call.range) && !inside(s.range, call.callee));
  // Options may follow the callback, so it is the last symbol without a name of its own.
  const callback = own.reduce<DocumentSymbol | undefined>(
    (last, s) =>
      PLAIN_NAME.test(s.name) || (last && before(s.range.start, last.range.start)) ? last : s,
    undefined,
  );
  const entry: DocumentSymbol = {
    name: call.name,
    test: call.name,
    kind: FUNCTION_KIND,
    range: call.range,
    selectionRange: { start: call.range.start, end: call.callee.end },
    // The callback without a name of its own gives its place to what it holds.
    children: own.flatMap((s) => (s === callback ? (s.children ?? []) : [s])),
  };
  return [...symbols.filter((s) => !inside(s.range, call.range)), entry];
}

type RawSymbols = readonly (DocumentSymbol | SymbolInformation)[];

/**
 * The server's symbols with the test calls it does not name, from the ranges around each place
 * of `outlineTestCalls.find`. Undefined for a flat answer: it has no tree to place a call in.
 */
export function withTestCalls(
  symbols: RawSymbols,
  lines: readonly string[],
  rules: NonNullable<LanguageProvider["outlineTestCalls"]>,
  positions: readonly LspPosition[],
  chains: readonly RangeChain[],
): DocumentSymbol[] | undefined {
  const tree = symbols.filter((s): s is DocumentSymbol => !("location" in s));
  if (tree.length !== symbols.length) return undefined;
  // In source order an outer call is placed before the calls inside it.
  return positions.reduce<DocumentSymbol[]>((out, start, i) => {
    let callee: LspRange | undefined;
    for (const range of chains[i] ?? []) {
      if (range.start.line !== start.line || range.start.character !== start.character) continue;
      const name = callee && rules.name(textIn(lines, callee), textIn(lines, range));
      if (callee && name !== undefined) return place(out, { name, range, callee });
      callee = range;
    }
    return out;
  }, tree);
}
