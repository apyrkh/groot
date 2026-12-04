import { MAX_DEPENDENT_FILES } from "./dependents";

/** Appended to a tool answer when the server was not ready at the cap. */
export function warmingNote(elapsedMs: number): string {
  return `(server warming up, ${(elapsedMs / 1000).toFixed(1)}s — retry)`;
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

interface Unsearched {
  path: string;
  mentions: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How many more calls load the rest, at 12 files per call. */
const callsLeft = (n: number) => plural(Math.ceil(n / MAX_DEPENDENT_FILES), "more call");

/** How a tool names a dry run in its text: the shell flag in a one-shot process, else the argument. */
export const dryRunWord = (oneShot: boolean) => (oneShot ? "--dry-run" : "dryRun=true");

/**
 * Files that use the name in projects that were not loaded. They are "mentions", not
 * references: a comment or a string counts too. The list is cut, with a count and the way to
 * get the rest: repeat the call, or, when they cannot all be loaded at once, a text search. A
 * one-shot process cannot continue by a repeat (each run loads the same projects): it says
 * what was not covered and to search these files as text.
 */
export function unsearchedNotes(
  files: readonly Unsearched[],
  symbol: string,
  tooMany: boolean,
  oneShot = false,
): string[] {
  if (files.length === 0) return [];
  const shown = files.slice(0, MAX_UNSEARCHED_LISTED);
  const out = shown.map((f) => `not searched: ${f.path} — ${plural(f.mentions, "mention")}`);
  const more = files.length - shown.length;
  const hint = oneShot
    ? `one groot run did not load these projects, and a repeat does not get further; search these files as text`
    : tooMany
      ? `too many separate projects use "${symbol}" to keep loaded at once; search these files as text`
      : `repeat the call to load them, ${callsLeft(files.length)}`;
  out.push(more > 0 ? `(+${more} more not searched; ${hint})` : `(${hint})`);
  return out;
}

/**
 * The one-line reason of a refused rename (or move): files named, a count, and the way on. In a
 * one-shot process a repeat loads the same projects again, so it names other ways on.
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
  if (oneShot) {
    const where = tooMany
      ? "in more separate projects than can stay loaded at once"
      : "in projects or files that one groot run did not load";
    const byHand = "use --dry-run for the edits known now and change the rest by hand";
    const ways =
      tooMany || op === "move"
        ? byHand
        : `${byHand}, or rename through the groot MCP server (lsp_rename loads the rest over repeat calls)`;
    return `${op} not started, nothing written: ${uses} ${where}: ${list}. A repeat of this command does not get further; ${ways}`;
  }
  return tooMany
    ? `rename not started: ${uses} in separate projects, more than can stay loaded at once, so the edit would be incomplete: ${list}. Repeat calls do not help: use dryRun=true for the known edits and change the rest by hand`
    : `rename not started: ${uses} in projects that are not loaded yet, so the edit would be incomplete: ${list}. Repeat the call to load them (${callsLeft(n)}), or use dryRun=true`;
}
