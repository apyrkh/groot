import { moreOnLineNote, resolvedAtNote, warmingNote } from "../../core/notes";
import { isInside, relative } from "../../core/paths";
import { isIdent, splitLines } from "../../core/position";

/** Path as shown to the agent: relative to the root, absolute when outside it. */
export function displayPath(root: string, path: string): string {
  return isInside(path, root) ? relative(root, path) : path;
}

/** First `max` UTF-16 units, one less when the cut would split a surrogate pair. */
export function headOf(text: string, max: number): string {
  const c = text.charCodeAt(max - 1);
  return text.slice(0, c >= 0xd800 && c <= 0xdbff ? max - 1 : max);
}

/** Trimmed text cut to `max` characters, with an ellipsis. */
export function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${headOf(t, max)}…` : t;
}

/** Text of the 0-based line, or "" when out of range. */
export function lineAt(text: string, line: number): string {
  return splitLines(text)[line] ?? "";
}

/** The identifier that covers `character` (UTF-16) on `line`; falls back to `fallback`. */
export function identifierAt(line: string, character: number, fallback: string): string {
  const chars = [...line];
  const offsets: number[] = [];
  let o = 0;
  for (const c of chars) {
    offsets.push(o);
    o += c.length;
  }
  let i = offsets.findIndex((off, k) => off + (chars[k] as string).length > character);
  // Past the end of the line: the cursor is after the last character.
  if (i < 0) i = chars.length;
  // The cursor may sit just after an identifier.
  if (i >= chars.length || !isIdent(chars[i] as string)) i -= 1;
  if (i < 0 || !isIdent(chars[i] as string)) return fallback;
  let a = i;
  let b = i;
  while (a > 0 && isIdent(chars[a - 1] as string)) a--;
  while (b < chars.length - 1 && isIdent(chars[b + 1] as string)) b++;
  return chars.slice(a, b + 1).join("");
}

/** Notes block that follows an answer: resolution notes, then the warming note. */
export function trailer(notes: readonly string[], warmingMs?: number): string[] {
  return warmingMs === undefined ? [...notes] : [...notes, warmingNote(warmingMs)];
}

export { moreOnLineNote, resolvedAtNote };

export function joinLines(lines: readonly string[]): string {
  return lines.join("\n");
}

/** "for name " when the symbol is known (empty when only a column was given). */
export function forSymbol(symbol: string): string {
  return symbol === "" ? "" : `for ${symbol} `;
}
