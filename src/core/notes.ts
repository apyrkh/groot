import { MAX_DEPENDENT_FILES } from "./dependents";

/** A word for a ready command, single-quoted when the shell would change it (`$state`, spaces). */
export const q = (word: string) =>
  /^[\w./:@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * Appended to an answer when the server was not ready at the cap. A process that stays alive
 * goes on loading, so there a repeat helps; a one-shot process starts again from nothing.
 */
export function warmingNote(elapsedMs: number, oneShot = false): string {
  return `(the language server was still loading after ${(elapsedMs / 1000).toFixed(1)} s; the answer may be incomplete${oneShot ? "" : "; repeat the command"})`;
}

/**
 * A call reached a server that is still importing its build (its ready signal has not come)
 * and nothing was sent. Not a failure: the message is the answer.
 */
export class ImportingError extends Error {
  constructor(engine: string, elapsedMs: number, capMs: number) {
    super(
      `${engine} is importing the project: ${Math.round(elapsedMs / 1000)} s so far. A first import downloads dependencies and can take minutes. Nothing was searched yet; repeat this call in ${Math.round(capMs / 1000)} s.`,
    );
    this.name = "ImportingError";
  }
}

/** Added to an answer when the import passed the provider's ceiling without its ready signal. */
export function importStuckNote(engine: string, elapsedMs: number): string {
  return `(${engine} has not finished importing after ${Math.floor(elapsedMs / 60_000)} min; results may be incomplete)`;
}

/** Added when the pre-call disk scan is off for a root because the root is too large. */
export function untrackedNote(maxFiles: number): string {
  return `(file changes are not tracked for this root: it has more than ${maxFiles} files, so edits made outside groot may be missing; results may be stale)`;
}

export function unknownToolText(name: string, known: readonly string[]): string {
  return known.length > 0
    ? `unknown operation "${name}" (known: ${known.join(", ")})`
    : `unknown operation "${name}" (none is available yet)`;
}

export const CANCELLED_TEXT = "cancelled";

export function resolvedAtNote(line: number): string {
  return `(resolved at line ${line})`;
}

export function moreOnLineNote(cols: readonly number[]): string {
  return `(${cols.length} more on line: cols ${cols.join(", ")})`;
}

/** The type check of a file gave no answer for its content within the wait. Never `clean`. */
export function checkNotFinishedNote(elapsedMs: number): string {
  return `(the type check did not finish in ${Math.round(elapsedMs / 1000)} s; errors may be missing)`;
}

export const MAX_UNSEARCHED_LISTED = 5;

interface Unsearched {
  path: string;
  mentions: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How many more calls load the rest, at 12 files per call (the budget of a process that stays alive). */
const callsLeft = (n: number) => plural(Math.ceil(n / MAX_DEPENDENT_FILES), "more call");

/**
 * Files that use the name in projects that were not loaded. They are "mentions", not
 * references: a comment or a string counts too. The list is cut, with a count and the way on:
 * a text search. A process that stays alive adds that a repeat loads more, when it does (not
 * when the projects cannot all stay loaded at once).
 */
export function unsearchedNotes(
  files: readonly Unsearched[],
  tooMany: boolean,
  oneShot = false,
): string[] {
  if (files.length === 0) return [];
  const shown = files.slice(0, MAX_UNSEARCHED_LISTED);
  const out = shown.map((f) => `not searched: ${f.path} — ${plural(f.mentions, "mention")}`);
  const more = files.length - shown.length;
  const repeat =
    oneShot || tooMany ? "" : `repeat the command to load them, ${callsLeft(files.length)}; or `;
  const hint = `${repeat}search these files as text`;
  out.push(more > 0 ? `(+${more} more not searched; ${hint})` : `(${hint})`);
  return out;
}

/**
 * The one-line reason of a refused rename or move: files named, a count, and the way on. A
 * process that stays alive adds that a repeat loads more, when it does.
 */
export function unsearchedRefusal(
  files: readonly Unsearched[],
  symbol: string,
  tooMany: boolean,
  oneShot = false,
  op: "rename" | "move" = "rename",
): string {
  const names = files.slice(0, MAX_UNSEARCHED_LISTED).map((f) => f.path);
  const more = files.length - names.length;
  const list = `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  const n = files.length;
  const uses = `${plural(n, "file")} use${n === 1 ? "s" : ""} "${symbol}"`;
  const where = tooMany
    ? "in more separate projects than can stay loaded at once"
    : "in projects that are not loaded";
  const byHand = "--dry-run for the edits known now and change the rest by hand";
  const way =
    oneShot || tooMany
      ? `Use ${byHand}`
      : `Repeat the command to load them (${callsLeft(n)}), or use ${byHand}`;
  return `${op} not started, nothing written: ${uses} ${where}: ${list}. ${way}`;
}

/** A rename or move refused because the server was not ready at the cap: nothing is written. */
export function loadingRefusal(op: "rename" | "move", elapsedMs: number, oneShot = false): string {
  return `${op} not started, nothing written: the language server was still loading after ${(elapsedMs / 1000).toFixed(1)} s, so the edit could be incomplete. Use --dry-run for the edits known now${oneShot ? "" : ", or repeat the command"}`;
}

/** A rename or move refused because the server's import passed its ceiling: nothing is written. */
export function importingRefusal(op: "rename" | "move"): string {
  return `${op} not started, nothing written: the server has not finished importing the project, so the edit could be incomplete. Use --dry-run for the edits known now, or run the command again after the import finishes`;
}
