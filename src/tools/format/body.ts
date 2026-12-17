import { headOf } from "./shared";

/** Body lines printed at most when a body is cut; the rest is named in a cut line. */
export const BODY_MAX_LINES = 60;
/** A body at most this much over `BODY_MAX_LINES` is printed whole: a cut hides more lines. */
export const BODY_SOFT_LINES = 20;
/** Longest body line printed; a longer one is cut with `…`. */
export const BODY_LINE_MAX = 200;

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

/** True when `bodyLines` would cut a body of these lines. */
export const bodyIsCut = (startLine: number, endLine: number): boolean =>
  endLine - startLine + 1 > BODY_MAX_LINES + BODY_SOFT_LINES;

export const bodySpan = (b: Pick<Body, "startLine" | "endLine">): string =>
  ` (lines ${b.startLine}-${b.endLine})`;

/**
 * Body lines indented two spaces. A body over `BODY_MAX_LINES + BODY_SOFT_LINES` is cut at
 * `BODY_MAX_LINES` with a line that says what to Read.
 */
export function bodyLines(b: Body): string[] {
  const total = b.endLine - b.startLine + 1;
  const cut = bodyIsCut(b.startLine, b.endLine);
  const shown = b.lines.slice(0, cut ? BODY_MAX_LINES : total).map((l) => {
    const t = l.trimEnd();
    return t === "" ? "" : `  ${t.length > BODY_LINE_MAX ? `${headOf(t, BODY_LINE_MAX)}…` : t}`;
  });
  if (cut) {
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
