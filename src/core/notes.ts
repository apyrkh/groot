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
