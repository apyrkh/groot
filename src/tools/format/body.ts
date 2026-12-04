import { headOf } from "./shared";

/** Body lines printed at most; the rest is named in a cut line. */
export const BODY_MAX_LINES = 60;
const BODY_LINE_MAX = 200;

/** Source of a symbol: its whole range, as whole lines. */
export interface Body {
  /** 1-based, inclusive. */
  startLine: number;
  endLine: number;
  /** Text of lines startLine..endLine. */
  lines: readonly string[];
  /** True when the symbol has members (a class): the cut line then also offers `outline`. */
  members: boolean;
}

/** Why no body was printed: no symbol at any target, or the targets are library source. */
export type NoBody = "symbol" | "library";

export const bodySpan = (b: Body): string => ` (lines ${b.startLine}-${b.endLine})`;

/** Body lines indented two spaces, cut at the cap with a line that says what to Read. */
export function bodyLines(b: Body): string[] {
  const shown = b.lines.slice(0, BODY_MAX_LINES).map((l) => {
    const t = l.trimEnd();
    return t === "" ? "" : `  ${t.length > BODY_LINE_MAX ? `${headOf(t, BODY_LINE_MAX)}…` : t}`;
  });
  const total = b.endLine - b.startLine + 1;
  if (total > BODY_MAX_LINES) {
    const from = b.startLine + BODY_MAX_LINES;
    shown.push(
      `  +${total - BODY_MAX_LINES} more lines → read lines ${from}-${b.endLine}${b.members ? " or groot outline" : ""}`,
    );
  }
  return shown;
}

export function noBodyNote(why: NoBody): string {
  return why === "library"
    ? "(no body: library source)"
    : "(no body: the server has no symbol at the definition)";
}
