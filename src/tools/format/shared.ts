import { moreOnLineNote, resolvedAtNote, warmingNote } from "../../core/notes";
import { type PathBase, shownPath } from "../../core/paths";
import { isIdent, splitLines } from "../../core/position";

export type { PathBase };

/** Path as shown to the agent: from the working directory, absolute when outside the root. */
export function displayPath(base: PathBase, path: string): string {
  return shownPath(base, path);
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
export function trailer(notes: readonly string[], warmingMs?: number, oneShot = false): string[] {
  return warmingMs === undefined ? [...notes] : [...notes, warmingNote(warmingMs, oneShot)];
}

export { moreOnLineNote, resolvedAtNote };

/**
 * A symbol as printed: its label and name, a constructor named once. A node with no label (from
 * groot's own parse of a CSS, HTML or JSON file) and a test entry are their name alone.
 */
export function symbolText(label: string, name: string): string {
  // A test entry's name says what it is: `it("adds an item")`.
  if (label === "" || label === "test") return name;
  return label === "constructor" && name === label ? label : `${label} ${name}`;
}

export function joinLines(lines: readonly string[]): string {
  return lines.join("\n");
}

/** "for name " when the symbol is known (empty when only a column was given). */
export function forSymbol(symbol: string): string {
  return symbol === "" ? "" : `for ${symbol} `;
}

/** `text` with each of the absolute `paths` written as it is shown. */
export function showPaths(text: string, base: PathBase, paths: readonly string[]): string {
  let out = text;
  // Longest first, so a path that starts another one is not cut.
  for (const p of [...paths].sort((a, b) => b.length - a.length))
    out = out.replaceAll(p, displayPath(base, p));
  return out;
}
