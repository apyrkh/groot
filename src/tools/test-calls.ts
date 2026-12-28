// The test calls of a file, placed in its document symbols: the server names only some of them,
// and only by their callback.
import { relative } from "../core/paths";
import type { LanguageProvider, OutlineTestCall } from "../providers/types";
import {
  type DocumentSymbol,
  type LspPosition,
  type LspRange,
  PLAIN_NAME,
  type SymbolInformation,
} from "./common";

/** True when the provider says that `path` is a test file of the root. */
export const isTestFile = (provider: LanguageProvider, root: string, path: string): boolean =>
  provider.isTestFile?.(relative(root, path)) ?? false;

const FUNCTION_KIND = 12;

const before = (a: LspPosition, b: LspPosition) =>
  a.line < b.line || (a.line === b.line && a.character <= b.character);
const inside = (inner: LspRange, outer: LspRange) =>
  before(outer.start, inner.start) && before(inner.end, outer.end);

const startsFirst = (a: DocumentSymbol, b: DocumentSymbol) =>
  a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character;

/** The entry of a call that holds `own` symbols of the server and `inner` calls. */
function entry(
  call: OutlineTestCall,
  own: readonly DocumentSymbol[],
  inner: readonly OutlineTestCall[],
): DocumentSymbol {
  // A callback without a name of its own, also one in a wrapper (`wrap() callback`), gives its
  // place to what it holds. A symbol of the table is no part of the test.
  const children = own
    .filter((s) => !inside(s.range, call.callee))
    .flatMap((s) => (PLAIN_NAME.test(s.name) ? [s] : (s.children ?? [])));
  return {
    name: call.name,
    test: call.name,
    kind: FUNCTION_KIND,
    range: call.range,
    selectionRange: { start: call.range.start, end: call.callee.end },
    children: place(children, inner),
  };
}

/**
 * The symbols with each call at the depth where it belongs: in the symbol around it, or beside
 * the symbols, with those inside the call under it. One pass, for files with 1,000 tests. The
 * calls are in source order, so an outer one comes before the calls inside it.
 */
function place(
  symbols: readonly DocumentSymbol[],
  calls: readonly OutlineTestCall[],
): DocumentSymbol[] {
  if (calls.length === 0) return [...symbols];
  const sorted = [...symbols].sort(startsFirst);
  const inSymbol = new Map<DocumentSymbol, OutlineTestCall[]>();
  const outer: { call: OutlineTestCall; own: DocumentSymbol[]; inner: OutlineTestCall[] }[] = [];
  let next = 0;
  /** Of the symbols that start before the call, the one that ends last. */
  let around: DocumentSymbol | undefined;
  for (const call of calls) {
    const last = outer.at(-1);
    if (last && inside(call.range, last.call.range)) {
      last.inner.push(call);
      continue;
    }
    for (; next < sorted.length; next++) {
      const s = sorted[next] as DocumentSymbol;
      if (!before(s.range.start, call.range.start)) break;
      if (!around || before(around.range.end, s.range.end)) around = s;
    }
    if (around && inside(call.range, around.range))
      inSymbol.get(around)?.push(call) ?? inSymbol.set(around, [call]);
    else outer.push({ call, own: [], inner: [] });
  }
  const out: DocumentSymbol[] = [];
  let at = 0;
  for (const s of sorted) {
    const held = inSymbol.get(s);
    while (at < outer.length && before(outer[at]!.call.range.end, s.range.start)) at++;
    const holder = outer[at];
    if (held) out.push({ ...s, children: place(s.children ?? [], held) });
    else if (holder && inside(s.range, holder.call.range)) holder.own.push(s);
    else out.push(s);
  }
  return [...out, ...outer.map((o) => entry(o.call, o.own, o.inner))];
}

/**
 * The server's symbols with the test calls, in source order. Undefined for a flat answer: it has
 * no tree to place a call in.
 */
export function withTestCalls(
  symbols: readonly (DocumentSymbol | SymbolInformation)[],
  calls: readonly OutlineTestCall[],
): DocumentSymbol[] | undefined {
  const tree = symbols.filter((s): s is DocumentSymbol => !("location" in s));
  return tree.length === symbols.length ? place(tree, calls) : undefined;
}
