import { MAX_DEPENDENT_FILES, MAX_WALKED_FILES } from "./dependents";
import type { Gaps } from "./gaps";
import { MAX_TEXT_FILE_BYTES } from "./source-text";

/** A word for a ready command, single-quoted when the shell would change it (`$state`, spaces). */
export const q = (word: string) =>
  /^[\w./:@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

/**
 * Appended to an answer when the server was not ready at the cap. A process that stays alive
 * goes on loading, so there a repeat helps; a one-shot process starts again from nothing.
 */
export function warmingNote(elapsedMs: number, oneShot = true): string {
  return `(the language server was still loading after ${(elapsedMs / 1000).toFixed(1)} s; the answer may be incomplete${oneShot ? "" : "; repeat the command"})`;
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
const MAX_MB = MAX_TEXT_FILE_BYTES / (1024 * 1024);

/** `a, b and 3 more`: at most `MAX_UNSEARCHED_LISTED` of them. */
function someOf(items: readonly string[]): string {
  const more = items.length - MAX_UNSEARCHED_LISTED;
  return `${items.slice(0, MAX_UNSEARCHED_LISTED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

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
  oneShot = true,
): string[] {
  if (files.length === 0) return [];
  const shown = files.slice(0, MAX_UNSEARCHED_LISTED);
  const out = shown.map(
    (f) =>
      `not searched: ${f.path} — ${f.mentions > 0 ? plural(f.mentions, "mention") : `over ${MAX_MB} MB, not read`}`,
  );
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
  oneShot = true,
  op: "rename" | "move" = "rename",
): string {
  const list = someOf(files.map((f) => f.path));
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
export function loadingRefusal(op: "rename" | "move", elapsedMs: number, oneShot = true): string {
  return `${op} not started, nothing written: the language server was still loading after ${(elapsedMs / 1000).toFixed(1)} s, so the edit could be incomplete. Use --dry-run for the edits known now${oneShot ? "" : ", or repeat the command"}`;
}

const unread = (paths: readonly string[], name: string) =>
  `${plural(paths.length, "file")} could not be read and may use "${name}": ${someOf(paths)}`;

/** A rename or move refused because source files or folders cannot be read, by the server neither. */
export const filesUnreadRefusal = (op: "rename" | "move", paths: readonly string[], name: string) =>
  `${op} not started, nothing written: ${unread(paths, name)}. Use --dry-run for the edits known now`;

/** `a, b +3 more`: at most `max` of them. */
export const firstOf = (items: readonly string[], max: number) =>
  `${items.slice(0, max).join(", ")}${items.length > max ? ` +${items.length - max} more` : ""}`;

/**
 * The notes for what an answer may miss, in a fixed order; none when nothing is missing. `shown`
 * turns a path of the record into the printed one.
 */
export function gapNotes(gaps: Gaps, shown: (path: string) => string, oneShot = true): string[] {
  const { unsearched, tooMany, walkCapped, unread, unknown, lost, warmingMs } = gaps;
  const out = unsearchedNotes(
    unsearched.map((f) => ({ ...f, path: shown(f.path) })),
    tooMany,
    oneShot,
  );
  if (walkCapped)
    out.push(
      `(the scan stopped after ${MAX_WALKED_FILES.toLocaleString("en-US")} files; uses in the rest may be missing)`,
    );
  if (unread.length > 0)
    out.push(
      `(could not read ${firstOf(unread.map(shown), MAX_UNSEARCHED_LISTED)}; uses there may be missing)`,
    );
  if (unknown) {
    const n = unknown.files.length;
    const dirs = unknown.dirs.map(shown);
    const command = [unknown.name, ...dirs.slice(0, MAX_UNSEARCHED_LISTED)].map(q).join(" ");
    out.push(
      `(${plural(n, "file")} under ${firstOf(dirs, MAX_UNSEARCHED_LISTED)} name${n === 1 ? "s" : ""} "${unknown.name}" and ${n === 1 ? "was" : "were"} not searched: groot grep ${command})`,
    );
  }
  for (const what of lost)
    out.push(`(the language server gave no answer for ${what}; the answer may be incomplete)`);
  if (warmingMs !== undefined) out.push(warmingNote(warmingMs, oneShot));
  return out;
}

/** Source files over the size limit, which the search for text mentions left out. */
export const notScannedNote = (paths: readonly string[]) =>
  `(not scanned for text mentions, over ${MAX_MB} MB: ${someOf(paths)})`;

/** What a rename to a name in use would do; no places when the server could not tell. */
const inUse = (places: readonly string[] | undefined) =>
  places
    ? `${plural(places.length, "place")} would change meaning: ${someOf(places)}`
    : "the language server could not check that every place keeps its meaning";

export const nameInUseRefusal = (name: string, places: readonly string[] | undefined) =>
  `rename not started, nothing written: "${name}" is already used here, and ${inUse(places)}. Use another name, or --dry-run for the edits and make them by hand`;

/** The same for a dry run. */
export const nameInUseNote = (name: string, places: readonly string[] | undefined) =>
  `("${name}" is already used here: ${inUse(places)}; without --dry-run this rename is refused)`;
