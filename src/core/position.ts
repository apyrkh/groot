import { moreOnLineNote, resolvedAtNote } from "./notes";

// Pure A2 resolution: loose `line + symbol` input to one LSP position. No I/O.

export interface PositionInput {
  /** 1-based. */
  line: number;
  symbol?: string;
  /** 1-based, in UTF-16 code units. Wins over `symbol`. */
  column?: number;
  /** 1-based match on the line. */
  occurrence?: number;
}

export interface ResolvedPosition {
  ok: true;
  /** 1-based line where the position ended up. */
  line: number;
  /** 1-based UTF-16 column. */
  column: number;
  /** LSP coordinates: 0-based line, UTF-16 offset. */
  lspLine: number;
  character: number;
  lineText: string;
  /** Ready-to-print notes, for example "(resolved at line 44)". */
  notes: string[];
}

export type Resolution = ResolvedPosition | { ok: false; error: string };

export const SEARCH_RADIUS = 3;
const SHOWN_LINE = 120;

// ID_Continue plus `$`, ZWNJ and ZWJ: letters, marks, digits and connector punctuation.
const IDENT = /^[\p{L}\p{M}\p{N}\p{Pc}$\u200c\u200d]$/u;

/** One identifier character (a whole code point). */
export function isIdent(ch: string): boolean {
  return IDENT.test(ch);
}

function charBefore(s: string, i: number): string {
  if (i <= 0) return "";
  const lo = s.charCodeAt(i - 1);
  if (lo >= 0xdc00 && lo <= 0xdfff && i >= 2) {
    const hi = s.charCodeAt(i - 2);
    if (hi >= 0xd800 && hi <= 0xdbff) return s.slice(i - 2, i);
  }
  return s[i - 1] as string;
}

function charAt(s: string, i: number): string {
  const cp = s.codePointAt(i);
  return cp === undefined ? "" : String.fromCodePoint(cp);
}

/** Splits on LF, CRLF and CR. A leading BOM is dropped. */
export function splitLines(text: string): string[] {
  return (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r\n|\r|\n/);
}

/** 0-based UTF-16 offsets of whole-identifier matches of `symbol` in `line`. */
export function findSymbol(line: string, symbol: string): number[] {
  const out: number[] = [];
  const checkStart = isIdent(charAt(symbol, 0));
  const checkEnd = isIdent(charBefore(symbol, symbol.length));
  let from = 0;
  for (;;) {
    const i = line.indexOf(symbol, from);
    if (i < 0) break;
    from = i + 1;
    if (checkStart && isIdent(charBefore(line, i))) continue;
    if (checkEnd && isIdent(charAt(line, i + symbol.length))) continue;
    out.push(i);
  }
  return out;
}

function shown(text: string): string {
  const t = text.trim();
  return t.length > SHOWN_LINE ? `${t.slice(0, SHOWN_LINE)}…` : t;
}

/** Lines to try, nearest first; the later line wins a tie. */
function searchOrder(line: number, count: number): number[] {
  const order = [line];
  for (let d = 1; d <= SEARCH_RADIUS; d++) order.push(line + d, line - d);
  return order.filter((l) => l >= 1 && l <= count);
}

export function resolvePosition(text: string, input: PositionInput): Resolution {
  const lines = splitLines(text);
  const { line, column, occurrence } = input;
  for (const [name, v] of [
    ["line", line],
    ["column", column],
    ["occurrence", occurrence],
  ] as const) {
    if (v !== undefined && !Number.isInteger(v))
      return { ok: false, error: `${name} must be a whole number, got ${v}` };
  }
  if (line < 1 || line > lines.length) {
    return {
      ok: false,
      error: `line ${line} is out of range (file has ${lines.length} line${lines.length === 1 ? "" : "s"})`,
    };
  }
  const given = lines[line - 1] as string;

  if (column !== undefined) {
    if (!Number.isInteger(column) || column < 1 || column > given.length + 1) {
      return {
        ok: false,
        error: `column ${column} is out of range on line ${line} (${given.length} chars): ${shown(given)}`,
      };
    }
    return {
      ok: true,
      line,
      column,
      lspLine: line - 1,
      character: column - 1,
      lineText: given,
      notes: [],
    };
  }

  const symbol = input.symbol;
  if (symbol === undefined || symbol === "") {
    return { ok: false, error: "symbol is required when column is not given" };
  }
  if (occurrence !== undefined && (!Number.isInteger(occurrence) || occurrence < 1)) {
    return { ok: false, error: `occurrence must be 1 or more, got ${occurrence}` };
  }

  for (const l of searchOrder(line, lines.length)) {
    const text1 = lines[l - 1] as string;
    const hits = findSymbol(text1, symbol);
    if (hits.length === 0) continue;
    const n = occurrence ?? 1;
    const cols = hits.map((h) => h + 1);
    if (n > hits.length) {
      return {
        ok: false,
        error: `occurrence ${n} requested, but line ${l} has ${hits.length} match${hits.length === 1 ? "" : "es"} of "${symbol}" (cols ${cols.join(", ")})`,
      };
    }
    const at = hits[n - 1] as number;
    const notes: string[] = [];
    if (l !== line) notes.push(resolvedAtNote(l));
    if (occurrence === undefined && hits.length > 1) notes.push(moreOnLineNote(cols.slice(1)));
    return {
      ok: true,
      line: l,
      column: at + 1,
      lspLine: l - 1,
      character: at,
      lineText: text1,
      notes,
    };
  }
  return {
    ok: false,
    error: `symbol "${symbol}" not found on line ${line} (searched ±${SEARCH_RADIUS} lines). Line unknown? Find the symbol by name with lsp_workspace_symbol. Line ${line}: ${shown(given)}`,
  };
}
