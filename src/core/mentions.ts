import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { type CallRuntime, scanSources, wordRegex } from "./dependents";
import { extname, join, relative } from "./paths";
import { splitLines } from "./position";
import { readSource } from "./source-text";

const BATCH = 64;

/** A file the rename edits, with its text before the edit. */
export interface EditedText {
  /** Absolute path. */
  path: string;
  /** Absolute path the file moves to: listed lines are shown and sorted under it. */
  moveTo?: string;
  /** Text the edit positions refer to. */
  before: string;
  /** Text after the edit, when it is written: shown lines come from it. */
  after?: string;
  /** 1-based places the rename edits. */
  positions: readonly { line: number; column: number }[];
  /** Edited ranges (1-based, end exclusive): a match that overlaps one is not listed. */
  ranges?: readonly EditRange[];
}

/** A 1-based range of one edit, end exclusive (UTF-16 columns). */
export interface EditRange {
  start: { line: number; column: number };
  end: { line: number; column: number };
}

/** A 0-based range of a text. `counts`: it is a mention; else a match of the regex there is none. */
export interface JudgedPlace {
  start: number;
  end: number;
  counts: boolean;
}

/** What to look for when it is not one identifier: a regex, and text each match holds. */
export interface MentionPattern {
  /** Global regex. */
  regex: RegExp;
  /** Plain text every match contains: files without it are not searched. */
  contains: string;
  /**
   * Places in a text of `file` (a line, or all of it) that are judged in their own way (relative
   * paths that lead to a file). `isSource` tells if a source file is at an absolute path.
   */
  also?(text: string, file: string, isSource: (path: string) => boolean): JudgedPlace[];
}

/** One line that still holds the name. */
export interface Mention {
  /** Absolute path. */
  path: string;
  /** 1-based line. */
  line: number;
  /** The whole source line, untrimmed. */
  text: string;
  /** True when `MentionPattern.also` found it. */
  also?: true;
}

export interface MentionsResult {
  /** Lines in edited files first, then other files; each group by path, then line. */
  lines: readonly Mention[];
  /** True when the walk limit cut the scan: files past it were never read. */
  walkCapped: boolean;
  /** Mentions in files that no server reads (`LanguageProvider.textOnlyExtensions`). */
  unread?: UnreadMentions;
  /** Absolute paths of source files over the size limit, which were not scanned. */
  tooLarge: readonly string[];
  /**
   * Absolute paths of source files and folders that are there but cannot be read: they may use the name, and the server cannot read them either.
   */
  failed: readonly string[];
  /** True when a scanned file holds `MentionOptions.name`, or one too large to scan may do. */
  holdsName: boolean;
}

/** What a formatter prints of them; the files that were not read are notes of the caller. */
export type ShownMentions = Pick<MentionsResult, "lines" | "walkCapped" | "unread">;

/** At most this many files are named in the note; more are counted. */
const NAMED_FILES = 2;

/** Text mentions in files that can use the code but that no server reads: counted, not checked. */
export interface UnreadMentions {
  /** Lines with a match. */
  lines: number;
  /** Files with a match. */
  files: number;
  /** Extensions of those files, sorted. */
  exts: readonly string[];
  /** Absolute paths of those files, sorted, when they are at most `NAMED_FILES`. */
  paths?: readonly string[];
  /** True when the walk limit cut the scan: there may be more. */
  walkCapped: boolean;
}

/**
 * 1-based lines of `text` with a match of `word` at a place not in `skip` ("line:col",
 * 1-based UTF-16 columns). A line with several matches is listed once.
 */
export function mentionsInText(
  text: string,
  word: RegExp,
  skip: ReadonlySet<string> = new Set(),
  ranges: readonly EditRange[] = [],
  also: (line: string) => readonly JudgedPlace[] = () => [],
): Omit<Mention, "path">[] {
  const out: Omit<Mention, "path">[] = [];
  const before = (a: EditRange["start"], b: EditRange["start"]) =>
    a.line < b.line || (a.line === b.line && a.column < b.column);
  // By line: a file with thousands of edits must not be compared match by edit.
  const byLine = new Map<number, EditRange[]>();
  for (const r of ranges)
    for (let l = r.start.line; l <= r.end.line; l++) {
      const list = byLine.get(l);
      if (list) list.push(r);
      else byLine.set(l, [r]);
    }
  const overlaps = (start: EditRange["start"], end: EditRange["start"]) =>
    byLine.get(start.line)?.some((r) => before(start, r.end) && before(r.start, end)) ?? false;
  splitLines(text).forEach((line, i) => {
    const kept = (from: number, to: number) => {
      const start = { line: i + 1, column: from + 1 };
      return (
        !skip.has(`${start.line}:${start.column}`) &&
        !overlaps(start, { line: i + 1, column: to + 1 })
      );
    };
    const judged = also(line);
    const extra = judged.some((m) => m.counts && kept(m.start, m.end));
    const other = (from: number, to: number) =>
      judged.some((m) => !m.counts && from < m.end && m.start < to);
    const matches = (m: RegExpExecArray) => {
      const end = m.index + m[0].length;
      return kept(m.index, end) && !other(m.index, end);
    };
    if (extra || [...line.matchAll(word)].some(matches))
      out.push({ line: i + 1, text: line, ...(extra ? { also: true } : {}) });
  });
  return out;
}

const byPathThenLine = (a: Mention, b: Mention) =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line;

/** Another search for the files no server reads: `pattern`, only on the lines `keep` accepts. */
export interface UnreadSearch {
  pattern: MentionPattern;
  keep: (m: Mention) => boolean;
}

export interface MentionOptions {
  /** Another search for the files no server reads. */
  unread?: UnreadSearch;
  /** Also tell if a source file holds this name as a whole word (`MentionsResult.holdsName`). */
  name?: string;
}

/**
 * Lines under `root` that still use `needle` (an identifier as a whole word, or a pattern),
 * outside the places the edit changes. Files: what the provider claims (as the dependents step) plus the edited
 * ones. A file that cannot be read or is too large is named in the result; a cancelled call returns no lines.
 */
export async function findMentions(
  runtime: CallRuntime,
  provider: LanguageProvider,
  root: string,
  needle: string | MentionPattern,
  edited: readonly EditedText[],
  signal?: AbortSignal,
  { unread: unreadSearch, name }: MentionOptions = {},
): Promise<MentionsResult> {
  const word = typeof needle === "string" ? wordRegex(needle) : needle.regex;
  const contains = typeof needle === "string" ? needle : needle.contains;
  const nameWord = name === undefined ? undefined : wordRegex(name);
  let holdsName = false;
  const lookForName = (text: string) => {
    if (nameWord && !holdsName && text.includes(name as string))
      holdsName = text.search(nameWord) >= 0;
  };
  const scan = await scanSources(runtime, provider, root);
  const sources = new Set(scan.candidates);
  const alsoIn = (file: string) =>
    typeof needle === "string" || !needle.also
      ? undefined
      : (text: string) => needle.also?.(text, file, (p) => sources.has(relative(root, p))) ?? [];
  const first: Mention[] = [];
  for (const f of edited) {
    lookForName(f.before);
    const skip = new Set(f.positions.map((p) => `${p.line}:${p.column}`));
    const found = mentionsInText(f.before, word, skip, f.ranges, alsoIn(f.path));
    const after = f.after === undefined ? undefined : splitLines(f.after);
    // An edit never adds or drops a line break, but fall back to the old text if one did.
    const shown = after && after.length === splitLines(f.before).length ? after : undefined;
    for (const m of found) {
      first.push({ ...m, path: f.moveTo ?? f.path, text: shown?.[m.line - 1] ?? m.text });
    }
  }

  const skipped = new Set(edited.map((f) => relative(root, f.path)));
  const todo = scan.candidates.filter((rel) => !skipped.has(rel));
  const rest: Mention[] = [];
  const tooLarge: string[] = [];
  const failed = scan.unread.map((rel) => join(root, rel));
  const cancelled = { lines: [], walkCapped: scan.walkCapped, tooLarge: [], failed: [], holdsName };
  for (let i = 0; i < todo.length; i += BATCH) {
    if (signal?.aborted) return cancelled;
    const found = await Promise.all(
      todo.slice(i, i + BATCH).map(async (rel) => {
        const path = join(root, rel);
        const read = await readSource(runtime, path);
        if (!("text" in read)) {
          if (read.why === "large") tooLarge.push(path);
          else if (read.why === "unread") failed.push(path);
          return [];
        }
        lookForName(read.text);
        const also = alsoIn(path);
        // Without a hit in the whole text there is no need to look line by line.
        if (!read.text.includes(contains) && !also?.(read.text).some((m) => m.counts)) return [];
        return mentionsInText(read.text, word, undefined, undefined, also).map((m) => ({
          path,
          ...m,
        }));
      }),
    );
    for (const ms of found) rest.push(...ms);
  }
  if (signal?.aborted) return cancelled;
  const unread = unreadSearch
    ? await countUnread(
        runtime,
        root,
        scan.extra,
        unreadSearch.pattern.regex,
        unreadSearch.pattern.contains,
        scan.walkCapped,
        signal,
        unreadSearch.keep,
      )
    : await countUnread(runtime, root, scan.extra, word, contains, scan.walkCapped, signal);
  if (signal?.aborted) return cancelled;
  return {
    lines: [...first.sort(byPathThenLine), ...rest.sort(byPathThenLine)],
    walkCapped: scan.walkCapped,
    tooLarge: tooLarge.sort(),
    failed: failed.sort(),
    holdsName: holdsName || (nameWord !== undefined && tooLarge.length > 0),
    ...(unread ? { unread } : {}),
  };
}

/**
 * Mentions of `needle` (an identifier as a whole word, or a pattern) in the files of `root` that
 * can use the provider's code but that no server reads. Undefined when the provider names no
 * such files or none holds a match; then nothing more is walked or read.
 */
export async function findUnreadMentions(
  runtime: CallRuntime,
  provider: LanguageProvider,
  root: string,
  needle: string | MentionPattern,
  signal?: AbortSignal,
): Promise<UnreadMentions | undefined> {
  if (!provider.textOnlyExtensions?.length) return undefined;
  const scan = await scanSources(runtime, provider, root);
  if (signal?.aborted) return undefined;
  const word = typeof needle === "string" ? wordRegex(needle) : needle.regex;
  const contains = typeof needle === "string" ? needle : needle.contains;
  return countUnread(runtime, root, scan.extra, word, contains, scan.walkCapped, signal);
}

async function countUnread(
  runtime: Runtime,
  root: string,
  files: readonly string[],
  word: RegExp,
  contains: string,
  walkCapped: boolean,
  signal?: AbortSignal,
  keep?: (m: Mention) => boolean,
): Promise<UnreadMentions | undefined> {
  let lines = 0;
  const hit = new Set<string>();
  for (let i = 0; i < files.length; i += BATCH) {
    if (signal?.aborted) return undefined;
    const counts = await Promise.all(
      files.slice(i, i + BATCH).map(async (rel) => {
        const path = join(root, rel);
        const read = await readSource(runtime, path);
        if (!("text" in read) || !read.text.includes(contains)) return 0;
        const found = mentionsInText(read.text, word);
        return keep ? found.filter((m) => keep({ path, ...m })).length : found.length;
      }),
    );
    counts.forEach((n, k) => {
      if (n === 0) return;
      lines += n;
      hit.add(files[i + k] as string);
    });
  }
  if (lines === 0) return undefined;
  const exts = [...new Set([...hit].map((rel) => extname(rel)))].sort();
  const paths = [...hit].sort().map((rel) => join(root, rel));
  return {
    lines,
    files: hit.size,
    exts,
    ...(paths.length <= NAMED_FILES ? { paths } : {}),
    walkCapped,
  };
}

/**
 * The note for mentions in files no server reads: `(also N text mentions in src/App.vue, not
 * checked)` or `… in M .astro files, …`, with `tail` after it (`not renamed`). `shown` turns a path
 * into the printed one.
 */
export function unreadNote(
  unread: UnreadMentions,
  shown: (path: string) => string,
  tail?: string,
): string {
  const n = `${unread.walkCapped ? "at least " : ""}${unread.lines} text mention${unread.lines === 1 ? "" : "s"}`;
  const files =
    unread.paths?.map(shown).join(", ") ??
    `${unread.files} ${unread.exts.join("/")} file${unread.files === 1 ? "" : "s"}`;
  return `(also ${n} in ${files}, not checked${tail ? `, ${tail}` : ""})`;
}
