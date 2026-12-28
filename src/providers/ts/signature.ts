import { skipLiteral } from "./scan";

/** The end of a block comment that starts above: no bracket and no comment start before it. */
const COMMENT_END = /^(?:(?!\/\*)[^(])*?\*\//;

/**
 * Lines of a declaration's signature: from `lines[0]` on, until the round brackets opened on
 * those lines are closed, at most `max` lines. `open` is true when the brackets are still open
 * after `max` lines.
 */
export function tsSignatureLines(
  lines: readonly string[],
  max: number,
): { count: number; open: boolean } {
  const text = lines.slice(0, max).join("\n");
  let depth = 0;
  let count = 1;
  let i = COMMENT_END.exec(lines[0] ?? "")?.[0].length ?? 0;
  while (i < text.length) {
    const next = Math.max(i + 1, skipLiteral(text, i));
    const breaks = text.slice(i, next).split("\n").length - 1;
    // A value over several lines (`const x = {`, a template string) is no part of the signature.
    if (breaks > 0 && depth === 0) return { count, open: false };
    count += breaks;
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    i = next;
  }
  return { count, open: depth > 0 };
}
