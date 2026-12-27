// Test calls that the server lists without a name or not at all (a table of cases, a
// condition), added to its document symbols with the exact ranges the server gives.
import type { ToolContext } from "../core/tool-core";
import type { ServerHandle } from "../lsp/server-handle";
import type { LspPosition, LspRange } from "./common";
import { type DocumentSymbol, PLAIN_NAME, type SymbolInformation } from "./outline";

interface SelectionRange {
  range: LspRange;
  parent?: SelectionRange;
}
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

export interface WithTestCalls {
  symbols: RawSymbols;
  /** 1-based lines of possible test calls that the server gave no ranges for. */
  unread: number[];
}

/** Lines that the note names, at most. */
const NOTE_LINES = 10;

/** One line that says which tests an outline may leave out. */
export function unreadTestsNote(unread: readonly number[]): string {
  const more = unread.length > NOTE_LINES ? ", …" : "";
  const at = `line${unread.length > 1 ? "s" : ""} ${unread.slice(0, NOTE_LINES).join(", ")}${more}`;
  return `(tests may be missing, see ${at}: the language server gave no ranges for them)`;
}

/**
 * The server's symbols with the test calls it does not name. Without such a call in the text
 * there is no request; calls without an answer are in `unread`.
 */
export async function withTestCalls(
  ctx: ToolContext,
  handle: ServerHandle,
  uri: string,
  symbols: RawSymbols,
  lines: readonly string[],
): Promise<WithTestCalls> {
  const rules = handle.provider.outlineTestCalls;
  const positions = rules?.find(lines) ?? [];
  if (!rules || positions.length === 0) return { symbols, unread: [] };
  const linesOf = (ps: readonly LspPosition[]) => [...new Set(ps.map((p) => p.line + 1))];
  const tree = symbols.filter((s): s is DocumentSymbol => !("location" in s));
  // A flat answer has no tree to place a call in.
  if (!handle.caps.selectionRange || tree.length !== symbols.length)
    return { symbols, unread: linesOf(positions) };
  let answer: (SelectionRange | null)[] | null;
  try {
    answer = await handle.request<(SelectionRange | null)[] | null>(
      "textDocument/selectionRange",
      { textDocument: { uri }, positions },
      ctx.signal,
    );
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    answer = null;
  }
  // In source order an outer call is placed before the calls inside it.
  const placed = positions.reduce<DocumentSymbol[]>((out, start, i) => {
    let callee: LspRange | undefined;
    for (let s = answer?.[i] ?? undefined; s; s = s.parent) {
      const { range } = s;
      if (range.start.line !== start.line || range.start.character !== start.character) continue;
      const name = callee && rules.name(textIn(lines, callee), textIn(lines, range));
      if (callee && name !== undefined) return place(out, { name, range, callee });
      callee = range;
    }
    return out;
  }, tree);
  return { symbols: placed, unread: linesOf(positions.filter((_, i) => !answer?.[i])) };
}
