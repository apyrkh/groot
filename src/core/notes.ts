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

export const MAX_UNSEARCHED_LISTED = 5;

/**
 * Files that use the name in projects that were not loaded. They are "mentions", not
 * references: a comment or a string counts too. The list is cut, with a count and the way to
 * search the rest: ask from one of the files, which loads its project.
 */
export function unsearchedNotes(files: readonly { path: string; mentions: number }[]): string[] {
  if (files.length === 0) return [];
  const shown = files.slice(0, MAX_UNSEARCHED_LISTED);
  const out = shown.map(
    (f) => `not searched: ${f.path} — ${f.mentions} mention${f.mentions === 1 ? "" : "s"}`,
  );
  const more = files.length - shown.length;
  const hint = "repeat the call to load more, or run it from one of these files";
  out.push(more > 0 ? `(+${more} more not searched; ${hint})` : `(${hint})`);
  return out;
}

/** One line for a refused rename: the files are named, the count says how many. */
export function unsearchedReason(files: readonly { path: string; mentions: number }[]): string {
  const names = files.slice(0, MAX_UNSEARCHED_LISTED).map((f) => f.path);
  const more = files.length - names.length;
  return `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}
