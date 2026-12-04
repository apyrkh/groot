// Completeness check of the token benchmark: parses groot's references and rename answers,
// and sorts the files of an `rg -w` oracle into classes. Pure: no process or file access.

/** What a `not searched` note tells the agent to do next. */
export type Way = { kind: "repeat"; calls: number } | { kind: "text" };

export interface Unsearched {
  /** Files named on `not searched:` lines. */
  files: string[];
  /** Files counted by `(+N more not searched; …)` but not named. */
  more: number;
  way: Way | undefined;
}

/** Files of an answer with the number of refs (or edits) in each. */
export interface AnswerFiles {
  files: Map<string, number>;
  unsearched: Unsearched;
}

const NOT_SEARCHED = /^not searched: (.+) — \d+ mentions?$/;
const MORE_NOT_SEARCHED = /^\(\+(\d+) more not searched; (.+)\)$/;
const REPEAT = /repeat the command to load them, (\d+) more calls?; or search these files as text$/;
const AS_TEXT = /search these files as text$/;

/** Reads the `not searched:` lines and the way-on line at the end of an answer. */
export function parseUnsearched(text: string): Unsearched {
  const out: Unsearched = { files: [], more: 0, way: undefined };
  for (const line of text.split("\n")) {
    const named = NOT_SEARCHED.exec(line);
    if (named) {
      out.files.push(named[1] as string);
      continue;
    }
    let hint: string | undefined;
    const more = MORE_NOT_SEARCHED.exec(line);
    if (more) {
      out.more = Number(more[1]);
      hint = more[2];
    } else if (line.startsWith("(") && line.endsWith(")")) hint = line.slice(1, -1);
    if (hint === undefined) continue;
    const repeat = REPEAT.exec(hint);
    if (repeat) out.way = { kind: "repeat", calls: Number(repeat[1]) };
    else if (AS_TEXT.test(hint)) out.way = { kind: "text" };
  }
  if ((out.files.length > 0 || out.more > 0) && out.way === undefined)
    throw new Error("`not searched` lines with no way-on line");
  return out;
}

/** The next step after an answer with `not searched` notes. `left` is the repeat budget, once set. */
export type NextStep =
  | { do: "stop" }
  | { do: "repeat"; left: number }
  | { do: "rg"; paths: string[]; wide: boolean };

/** Decides what an agent does after an answer: repeat the command, run one `rg -w`, or stop. */
export function nextStep(u: Unsearched, left: number | undefined): NextStep {
  if (u.way === undefined) return { do: "stop" };
  if (u.way.kind === "repeat") {
    const budget = left ?? u.way.calls;
    return budget <= 0 ? { do: "stop" } : { do: "repeat", left: budget - 1 };
  }
  const wide = u.more > 0;
  return { do: "rg", paths: wide ? ["."] : u.files, wide };
}

const REFS_HEADER = /(\d+) refs? in (\d+) files?(?: \(showing (\d+)(?:-(\d+))?\))?$/;
/** One run of the compact form: an optional enclosing name, then positions. */
const RUN = String.raw`(?:[^\s·]+ )?\d+:\d+(?: \d+:\d+)*`;
/** `<path>  <run> · <run> …`, for example `src/a.ts  3:10 · run 12:9 14:3`. */
const COMPACT = new RegExp(String.raw`^(\S.*?) {2}(${RUN}(?: · ${RUN})*)$`);
const POSITION = /^\d+:\d+$/;
const SNIPPET = /^ {2}\d+:\d+/;

/**
 * Files of a references answer, over all its pages (snippet form or compact form). Throws when
 * the refs and files it reads differ from the header, so a format change cannot pass silently.
 */
export function parseReferences(pages: readonly string[]): AnswerFiles {
  const files = new Map<string, number>();
  const first = pages[0] ?? "";
  if (pages.length === 1 && first.startsWith("no references found"))
    return { files, unsearched: parseUnsearched(first) };
  let total = -1;
  let fileCount = -1;
  let seen = 0;
  for (const page of pages) {
    const lines = page.split("\n");
    const head = REFS_HEADER.exec(lines[0] ?? "");
    if (!head) throw new Error(`not a references header: ${lines[0]}`);
    const n = Number(head[1]);
    const m = Number(head[2]);
    if (total >= 0 && (n !== total || m !== fileCount))
      throw new Error(`pages disagree: ${lines[0]} after ${total} refs in ${fileCount} files`);
    total = n;
    fileCount = m;
    const from = head[3] === undefined ? 1 : Number(head[3]);
    const to = head[3] === undefined ? n : Number(head[4] ?? head[3]);
    if (from !== seen + 1) throw new Error(`page starts at ${from}, expected ${seen + 1}`);
    let onPage = 0;
    let current: string | undefined;
    const body = lines.slice(1);
    for (const [i, line] of body.entries()) {
      if (line === "" || NOT_SEARCHED.test(line)) continue;
      if (/^\+\d+ more → --offset /.test(line) || line === "--snippets for source lines") continue;
      // A note is `(...)`; a path may start with `(` too (a route group), so a path line is
      // told by its shape: positions after it (compact form) or a snippet line below it.
      const isPath = !line.startsWith("(") || COMPACT.test(line) || SNIPPET.test(body[i + 1] ?? "");
      if (!isPath) continue;
      if (SNIPPET.test(line)) {
        if (current === undefined) throw new Error(`snippet line before a path: ${line}`);
        files.set(current, (files.get(current) ?? 0) + 1);
        onPage++;
        continue;
      }
      const compact = COMPACT.exec(line);
      if (compact) {
        const file = compact[1] as string;
        const k = (compact[2] as string).split(" ").filter((t) => POSITION.test(t)).length;
        files.set(file, (files.get(file) ?? 0) + k);
        onPage += k;
        current = undefined;
        continue;
      }
      current = line;
    }
    if (onPage !== to - from + 1)
      throw new Error(`page ${from}-${to} lists ${onPage} refs, header says ${to - from + 1}`);
    seen = to;
  }
  if (seen !== total) throw new Error(`pages list ${seen} refs, header says ${total}`);
  if (files.size !== fileCount)
    throw new Error(`pages list ${files.size} files, header says ${fileCount}`);
  return { files, unsearched: parseUnsearched(pages[pages.length - 1] ?? "") };
}

const RENAME_HEADER =
  /^(?:Renamed|Would rename) .+ → .+: (\d+) edits? in (\d+) files? \((?:applied|dry run, nothing written)\)$/;
const RENAME_FILE = /^(.+): (\d+:\d+(?:, \d+:\d+)*)(?: \+(\d+) more)?$/;
const RENAME_UNLISTED = /^\+(\d+) more files? \((\d+) edits?\) not listed$/;

/**
 * Files of a rename answer (applied or dry run). Throws when the edits and files it reads differ
 * from the header, or when some files are not listed (the answer cannot be checked then).
 */
export function parseRename(text: string): AnswerFiles {
  const lines = text.split("\n");
  const head = RENAME_HEADER.exec(lines[0] ?? "");
  if (!head) throw new Error(`not a rename header: ${lines[0]}`);
  const files = new Map<string, number>();
  let edits = 0;
  for (const line of lines.slice(1)) {
    if (line === "" || NOT_SEARCHED.test(line)) continue;
    if (line.startsWith("(") && !RENAME_FILE.test(line)) continue;
    const unlisted = RENAME_UNLISTED.exec(line);
    if (unlisted) throw new Error(`rename answer does not list ${unlisted[1]} files`);
    const f = RENAME_FILE.exec(line);
    if (!f) throw new Error(`not a rename line: ${line}`);
    const k = (f[2] as string).split(", ").length + Number(f[3] ?? 0);
    files.set(f[1] as string, k);
    edits += k;
  }
  if (edits !== Number(head[1]) || files.size !== Number(head[2]))
    throw new Error(`rename lists ${edits} edits in ${files.size} files: ${lines[0]}`);
  return { files, unsearched: parseUnsearched(text) };
}

/** Files of `rg -n` output (`path:line:text`), without a leading `./`. */
export function rgFiles(output: string): Set<string> {
  const out = new Set<string>();
  for (const line of output.split("\n")) {
    const m = /^(?:\.\/)?(.+?):\d+:/.exec(line);
    if (m) out.add(m[1] as string);
  }
  return out;
}

export type NoteKind = "not-a-ref" | "known-miss";
export interface Note {
  kind: NoteKind;
  why: string;
}
/** Notes of one task, by file path relative to the workspace. */
export type TaskNotes = Readonly<Record<string, Note>>;

export interface Completeness {
  /** Files `rg -w` finds. */
  oracle: number;
  found: string[];
  named: string[];
  explained: string[];
  knownMiss: string[];
  unexplained: string[];
  /** Files groot lists that `rg -w` does not find (for example an alias). Information only. */
  grootOnly: string[];
  /** Notes that match no `rg`-only file of the task. */
  stale: string[];
  baseline?: {
    /** Files that use the symbol (found, named or known miss) and the baseline does not list. */
    misses: string[];
    /** Files the baseline lists that the notes explain as not a reference. */
    falseHits: string[];
  };
}

export interface ClassifyInput {
  oracle: readonly string[];
  /** Files the final answer of the groot flow lists. */
  found: ReadonlySet<string>;
  /** Files the answer names as `not searched` (and files of the text search it asked for). */
  named: ReadonlySet<string>;
  notes: TaskNotes;
  baseline?: ReadonlySet<string>;
}

const sorted = (xs: Iterable<string>) => [...xs].sort();

/** Sorts each oracle file into found / named / explained / known miss / unexplained. */
export function classify(input: ClassifyInput): Completeness {
  const { found, named, notes } = input;
  const oracle = new Set(input.oracle);
  const out: Completeness = {
    oracle: oracle.size,
    found: [],
    named: [],
    explained: [],
    knownMiss: [],
    unexplained: [],
    grootOnly: sorted([...found].filter((f) => !oracle.has(f))),
    stale: [],
  };
  for (const [file, note] of Object.entries(notes)) {
    if (note.kind !== "not-a-ref" && note.kind !== "known-miss")
      throw new Error(`note for ${file}: unknown kind "${String(note.kind)}"`);
    if (typeof note.why !== "string" || note.why.trim() === "")
      throw new Error(`note for ${file}: no reason`);
    if (!oracle.has(file) || found.has(file) || named.has(file)) out.stale.push(file);
  }
  out.stale.sort();
  for (const file of sorted(oracle)) {
    if (found.has(file)) out.found.push(file);
    else if (named.has(file)) out.named.push(file);
    else if (notes[file]?.kind === "not-a-ref") out.explained.push(file);
    else if (notes[file]?.kind === "known-miss") out.knownMiss.push(file);
    else out.unexplained.push(file);
  }
  if (input.baseline !== undefined) {
    const b = input.baseline;
    const uses = [...out.found, ...out.named, ...out.knownMiss];
    out.baseline = {
      misses: sorted(uses.filter((f) => !b.has(f))),
      falseHits: out.explained.filter((f) => b.has(f)),
    };
  }
  return out;
}

/** Regex-escapes a name, so `rg` matches it as text (a name may hold `$` or other regex characters). */
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether an agent follows `not searched` notes after a call. An applied rename never does: with
 * unsearched files groot refuses it (so there is no answer to follow), and a repeat call would
 * rename again, after the old name is gone. A dry run and references do follow them.
 */
export const followsNotes = (cmd: string, args: { dryRun?: boolean }) =>
  cmd !== "rename" || args.dryRun === true;

/** Files of the lines of an `rg -n` output, in order, without empty lines (empty output: none). */
export function renameFiles(output: string): string[] {
  const files = output
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => l.split(":")[0] as string);
  return [...new Set(files)];
}
