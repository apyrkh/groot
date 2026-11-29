/** Appended to a tool answer when the server was not ready at the cap. */
export function warmingNote(elapsedMs: number): string {
  return `(server warming up, ${(elapsedMs / 1000).toFixed(1)}s — retry)`;
}

export function unknownToolText(name: string, known: readonly string[]): string {
  return known.length > 0
    ? `unknown tool "${name}" (known: ${known.join(", ")})`
    : `unknown tool "${name}" (no tools are available yet)`;
}

export const CANCELLED_TEXT = "cancelled";

export function resolvedAtNote(line: number): string {
  return `(resolved at line ${line})`;
}

export function moreOnLineNote(cols: readonly number[]): string {
  return `(${cols.length} more on line: cols ${cols.join(", ")})`;
}

export function staleDiagnosticsNote(elapsedMs: number): string {
  return `(no fresh diagnostics in ${(elapsedMs / 1000).toFixed(1)}s — may be stale, retry)`;
}
