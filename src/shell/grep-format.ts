// Pure formatters of `groot grep`. Locked by golden tests.

import { firstOf } from "../core/notes";
import { LONG_LINE_CHARS } from "../core/text-files";
import { headOf, symbolText as text } from "../tools/format/shared";
import type { AtSymbol } from "./format";

/** A source line is cut to this many characters around its first match, as `refs` snippets. */
export const HIT_TEXT_MAX = 100;
/** Characters kept before the match when the line is cut on the left. */
const LEFT_CONTEXT = 30;

/** One line with a match. */
export interface GrepHit {
  /** 1-based line. */
  line: number;
  /** The whole source line. */
  text: string;
  /** 0-based UTF-16 column and length of the first match on the line. */
  column: number;
  length: number;
}

/** Hits inside one symbol, or at the top level of the file (`symbol` undefined). */
export interface GrepGroup {
  symbol?: AtSymbol | undefined;
  /** The next symbol that counts around it. */
  parent?: AtSymbol | undefined;
  hits: readonly GrepHit[];
}

export interface GrepFile {
  /** Path as shown: relative to the working directory. */
  path: string;
  /** True for a file of the structure provider (TS/JS). */
  code: boolean;
  /** Hits grouped by enclosing symbol; undefined when the file has no structure. */
  groups?: readonly GrepGroup[] | undefined;
  /** Hits in line order (used when `groups` is undefined). */
  hits: readonly GrepHit[];
}

export interface GrepNotes {
  /** No hits for a pattern with `\|`: the same command with `|` (alternation in a JS regex). */
  alternation?: string | undefined;
  /** Hits and files left out because they are in tests (without `--tests`). */
  tests?: { hits: number; files: number } | undefined;
  /** Code files on the page shown without symbols because the structure bound was reached. */
  unstructured?: { files: number; bound: number } | undefined;
  /** Code files on the page whose symbols the server could not give. */
  failed?: number | undefined;
  /** Hits and files left out because they are under a folder the provider skips (`build`). */
  skipped?: { hits: number; files: number; dirs: readonly string[] } | undefined;
  /** Files under folders the provider skips, too many to read for the note above. */
  skippedUnread?: { files: number; dirs: readonly string[] } | undefined;
  /** Code files on the page with a very long line (minified, bundled): no symbols asked. */
  longLines?: readonly string[] | undefined;
  /** Binary files with a match, as shown: not shown. */
  binary?: readonly string[] | undefined;
  /** Files over the size bound, as shown: not searched. */
  large?: { files: readonly string[]; mb: number } | undefined;
  /** Files and folders that are there but cannot be read, as shown. */
  unread?: readonly string[] | undefined;
  /** The file walk stopped at this many files. */
  walkCapped?: number | undefined;
}

export interface GrepInput {
  /** Hits (lines with a match) and files with hits, in scope. */
  total: number;
  files: number;
  offset: number;
  /** The page, in display order: TS/JS files first, then the others. */
  page: readonly GrepFile[];
  /** Hits left after the page, and the files they are in. */
  more?: { hits: number; files: number } | undefined;
  notes: GrepNotes;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Paths named in a note: the first few, then how many more. */
const NOTE_PATHS = 3;
const pathList = (paths: readonly string[]) =>
  paths.length <= NOTE_PATHS
    ? paths.join(", ")
    : `${paths.slice(0, NOTE_PATHS).join(", ")} and ${paths.length - NOTE_PATHS} more`;

/**
 * The separator line before the files the code provider does not claim: the order starts again
 * there (code files come first). Neutral text: some of those files have symbols too.
 */
export const OTHER_FILES = "-- other files --";

/** A source line, trimmed and cut to `HIT_TEXT_MAX` around its first match. */
export function hitText(hit: GrepHit): string {
  const t = hit.text.trimEnd();
  const lead = t.length - t.trimStart().length;
  if (hit.column + hit.length - lead <= HIT_TEXT_MAX) {
    const s = t.slice(lead);
    return s.length > HIT_TEXT_MAX ? `${headOf(s, HIT_TEXT_MAX)}…` : s;
  }
  let start = Math.max(lead, hit.column - LEFT_CONTEXT);
  // Never start inside a surrogate pair.
  const c = t.charCodeAt(start);
  if (c >= 0xdc00 && c <= 0xdfff) start++;
  const s = t.slice(start);
  return `…${s.length > HIT_TEXT_MAX ? `${headOf(s, HIT_TEXT_MAX)}…` : s}`;
}

/** A symbol with its range, as `groot at` names it. */
const named = (s: AtSymbol) => `${text(s.label, s.name)} (lines ${s.startLine}-${s.endLine})`;

function header(g: GrepGroup): string {
  if (!g.symbol) return "top level";
  const { symbol, parent } = g;
  return `${named(symbol)}${parent ? ` in ${named(parent)}` : ""}`;
}

const hitLine = (indent: string, h: GrepHit) => `${indent}${h.line}: ${hitText(h)}`.trimEnd();

function summary(input: { total: number; files: number; offset: number; shown: number }): string {
  const { total, files, offset, shown } = input;
  const range = shown === 1 ? `${offset + 1}` : `${offset + 1}-${offset + shown}`;
  const showing = shown === total ? "" : ` (showing ${range})`;
  return `${plural(total, "hit")} in ${plural(files, "file")}${showing}`;
}

function noteLines(notes: GrepNotes): string[] {
  const out: string[] = [];
  if (notes.alternation)
    out.push(
      `(in groot grep | is the alternation and \\| is a literal |; try: ${notes.alternation})`,
    );
  if (notes.skipped && notes.skipped.hits > 0)
    out.push(
      `+${plural(notes.skipped.hits, "hit")} in ${plural(notes.skipped.files, "file")} under ${pathList(notes.skipped.dirs)} left out (a folder groot skips): add it as a path`,
    );
  if (notes.skippedUnread)
    out.push(
      `(${plural(notes.skippedUnread.files, "file")} under ${pathList(notes.skippedUnread.dirs)} not searched (a folder groot skips): add it as a path)`,
    );
  if (notes.tests && notes.tests.hits > 0)
    out.push(
      `+${plural(notes.tests.hits, "hit")} in ${plural(notes.tests.files, "test file")} left out: add --tests`,
    );
  if (notes.unstructured && notes.unstructured.files > 0)
    out.push(
      `(symbols for the first ${notes.unstructured.bound} TS/JS files only: hits in ${plural(notes.unstructured.files, "more file")} are shown without them)`,
    );
  if (notes.failed)
    out.push(`(no symbols for ${plural(notes.failed, "file")}; their hits are shown without them)`);
  if (notes.longLines && notes.longLines.length > 0)
    out.push(
      `(no symbols for ${plural(notes.longLines.length, "file")} with a line over ${LONG_LINE_CHARS} characters (minified or bundled): ${pathList(notes.longLines)}; their hits are shown without them)`,
    );
  if (notes.binary && notes.binary.length > 0)
    out.push(
      `(${plural(notes.binary.length, "binary file")} with a match, not shown: ${pathList(notes.binary)})`,
    );
  if (notes.large && notes.large.files.length > 0)
    out.push(
      `(${plural(notes.large.files.length, "file")} over ${notes.large.mb} MB not searched: ${pathList(notes.large.files)})`,
    );
  if (notes.unread && notes.unread.length > 0)
    out.push(`(could not read ${firstOf(notes.unread, NOTE_PATHS)})`);
  if (notes.walkCapped)
    out.push(
      `(the file listing stopped at ${notes.walkCapped} files, so later files were not searched)`,
    );
  return out;
}

/**
 * Hits grouped by file, TS/JS files first; inside a TS/JS file, by the enclosing symbol with
 * its line range, or `top level`. Then the count of further hits and the notes.
 */
export function formatGrep(input: GrepInput): string {
  const shown = input.page.reduce((n, f) => n + f.hits.length, 0);
  const out: string[] = [];
  if (input.total === 0) out.push("no hits");
  else if (shown === 0)
    out.push(
      `${plural(input.total, "hit")} in ${plural(input.files, "file")}, --offset ${input.offset} is past the end (use --offset 0)`,
    );
  else out.push(summary({ ...input, shown }));
  let other = false;
  for (const f of input.page) {
    if (!f.code && !other) {
      other = true;
      out.push(OTHER_FILES);
    }
    out.push(f.path);
    if (f.groups)
      for (const g of f.groups) {
        out.push(`  ${header(g)}`);
        for (const h of g.hits) out.push(hitLine("    ", h));
      }
    else for (const h of f.hits) out.push(hitLine("  ", h));
  }
  if (input.more && input.more.hits > 0)
    out.push(
      `+${input.more.hits} more ${input.more.hits === 1 ? "hit" : "hits"} in ${plural(input.more.files, "file")} → --offset ${input.offset + shown}, or narrow with a path`,
    );
  out.push(...noteLines(input.notes));
  return `${out.join("\n")}\n`;
}

export interface GrepFilesInput {
  total: number;
  files: number;
  offset: number;
  /** Files on the page, in display order, with their hit counts. */
  page: readonly { path: string; code: boolean; hits: number }[];
  notes: GrepNotes;
}

/** `--files`: one line per file with its hit count. */
export function formatGrepFiles(input: GrepFilesInput): string {
  const out: string[] = [];
  const shown = input.page.length;
  if (input.total === 0) out.push("no hits");
  else if (shown === 0)
    out.push(
      `${plural(input.total, "hit")} in ${plural(input.files, "file")}, --offset ${input.offset} is past the end (use --offset 0)`,
    );
  else {
    const range =
      shown === 1 ? `${input.offset + 1}` : `${input.offset + 1}-${input.offset + shown}`;
    const showing = shown === input.files ? "" : ` (showing files ${range})`;
    out.push(`${plural(input.total, "hit")} in ${plural(input.files, "file")}${showing}`);
  }
  let other = false;
  for (const f of input.page) {
    if (!f.code && !other) {
      other = true;
      out.push(OTHER_FILES);
    }
    out.push(`${f.path} (${f.hits})`);
  }
  const left = input.files - input.offset - shown;
  if (shown > 0 && left > 0)
    out.push(`+${plural(left, "more file")} → --offset ${input.offset + shown}`);
  out.push(...noteLines(input.notes));
  return `${out.join("\n")}\n`;
}

/** An invalid pattern: the engine's reason and how the flavor differs from ripgrep's. */
export const invalidPattern = (pattern: string, reason: string) =>
  `invalid pattern ${JSON.stringify(pattern)}: ${reason}; groot grep takes a JavaScript regex (no (?i): use -i; no \\A or \\z: use ^ and $; -F for a literal)`;
export const couldNotRead = (path: string) => `could not read ${path}`;
export const nothingToSearch = (path: string) => `no file to search under ${path}`;
export const outsideWorkspace = (path: string) =>
  `${path} is outside the workspace; give a folder inside it, or a file`;
/** The search ran past its time bound: most often a pattern that backtracks without end. */
export const searchStopped = (pattern: string, seconds: number) =>
  `the search for ${JSON.stringify(pattern)} was stopped after ${seconds} s: the pattern backtracks too much (nested repeats such as (a+)+); simplify it, or use -F for a literal`;
