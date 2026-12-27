import type { SourcePosition } from "../types";

/** Offset of each line's start in `lines.join("\n")`. */
export function lineStarts(lines: readonly string[]): number[] {
  let at = 0;
  return lines.map((l) => {
    const start = at;
    at += l.length + 1;
    return start;
  });
}

/** The places in the text where a global pattern matches, in order. */
export function placesOf(lines: readonly string[], pattern: RegExp): SourcePosition[] {
  const starts = lineStarts(lines);
  let line = 0;
  return [...lines.join("\n").matchAll(pattern)].map((m) => {
    while ((starts[line + 1] ?? Number.POSITIVE_INFINITY) <= m.index) line++;
    return { line, character: m.index - (starts[line] as number) };
  });
}
