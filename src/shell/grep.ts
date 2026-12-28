// `groot grep <pattern> [path …]`: a text search; each hit in a TS/JS file is shown under the
// symbol that encloses it, from the server's document symbols (as `groot at`).

import { SHELL_LOAD } from "../core/budget";
import { escapeRegExp, MAX_WALKED_FILES } from "../core/dependents";
import { extname, fromCwd, isInside, relative, resolve } from "../core/paths";
import { MAX_TEXT_FILE_BYTES, readSource, type SourceText } from "../core/source-text";
import { hasLongLine, listTextFiles } from "../core/text-files";
import type { LanguageProvider, StructureProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import type { OutlineData } from "../tools/outline";
import { enclosingSymbol } from "./at";
import { fileNotFound } from "./format";
import {
  couldNotRead,
  formatGrep,
  formatGrepFiles,
  type GrepFile,
  type GrepGroup,
  type GrepHit,
  type GrepNotes,
  invalidPattern,
  nothingToSearch,
  outsideWorkspace,
  searchStopped,
} from "./grep-format";
import type { ShellDeps, ShellOutput } from "./shell";

/** Hits (or files with `--files`) shown when `--limit` is not given. */
export const GREP_LIMIT = 50;
/**
 * TS/JS files of one call that get their symbols: the one-shot budget of files opened by one
 * step. Hits in further files of the page are shown without symbols, with a note.
 */
export const STRUCTURE_FILES = SHELL_LOAD.dependentFiles;
/** Files read at once. */
const READ_BATCH = 64;
/** Outline calls at once, after the first one has started the server. */
const OUTLINE_BATCH = 8;
/**
 * The most time the search of one call may take. A JavaScript regex can backtrack for ever
 * (`(a+)+$` on a long line of `a`); the search runs in a worker, stopped at this bound.
 */
export const SEARCH_TIMEOUT_MS = 10_000;
/**
 * Files under folders groot skips that are read only to count their hits for a note. Past it
 * (a committed `dist`, a vendored `node_modules`), they are not read and the note counts files.
 */
export const SKIPPED_READ_MAX = 1000;

/** Searches texts, see `searchTexts`; `timeout` when it ran past `timeoutMs` and was stopped. */
export interface Searcher {
  run(input: SearchInput, timeoutMs: number): Promise<SearchResult[] | "timeout">;
  close(): void;
}

/** A searcher on the main thread, with no time bound: for tests. */
export const inProcessSearcher: Searcher = {
  run: async (input) => searchTexts(input),
  close: () => {},
};

/** What `groot grep` needs from the host: the files of the root, and how to read them. */
export interface GrepFiles {
  /** The files of the root (see `listTextFiles`), relative to the root. */
  list(root: string): Promise<{
    code: readonly string[];
    other: readonly string[];
    skipped?: readonly { path: string; dir: string }[];
    unread?: readonly string[];
    walkCapped: boolean;
  }>;
  /**
   * The files under a folder of the root that the listing of `list` leaves out (under
   * `node_modules`, a gitignored folder), walked on their own without skipping any folder:
   * relative to that folder.
   * Missing: such a folder has nothing to search.
   */
  listFolder?(dir: string): Promise<{
    code: readonly string[];
    other: readonly string[];
    unread?: readonly string[];
    walkCapped: boolean;
  }>;
  /** True for a file whose hits get symbols (the structure provider claims it). */
  isCode(path: string): boolean;
  /**
   * True for a file that is not code but has a structure from groot's own parse (CSS, HTML,
   * JSON): its hits get symbols too, outside the bound of code files. Missing: none.
   */
  isStructured?(path: string): boolean;
  /** True for a test file, by its path relative to the root. */
  isTest(relPath: string): boolean;
  /** See `readSource`. */
  read(path: string): Promise<SourceText>;
  /** The walk limit, for the note when it was reached. */
  walkLimit: number;
  /** The size bound of `read`, in MB, for the note. */
  maxMb: number;
  /** A searcher for one call, closed after it. Missing: `inProcessSearcher`. */
  searcher?(): Searcher;
}

/**
 * The provider with no ignored folders but `.git`, for the walk of a folder named as an
 * argument: a package ships its code in `dist`.
 */
function skipsNothing(provider: LanguageProvider): LanguageProvider {
  return { ...provider, ignoredDirs: [".git"], buildDirs: [] };
}

/**
 * The files of `groot grep` from the tree scan of `provider`, whose files get symbols; the files
 * of `structures` get symbols from groot's own parse.
 */
export function grepFiles(
  runtime: Runtime,
  provider: LanguageProvider,
  structures: readonly StructureProvider[] = [],
): GrepFiles {
  return {
    list: (root) => listTextFiles(runtime, provider, root),
    listFolder: (dir) => listTextFiles(runtime, skipsNothing(provider), dir),
    isCode: (path) => provider.languageIdFor(path) !== undefined,
    isStructured: (path) => structures.some((s) => s.extensions.includes(extname(path))),
    isTest: (rel) => provider.isTestFile?.(rel) ?? false,
    read: (path) => readSource(runtime, path),
    walkLimit: MAX_WALKED_FILES,
    maxMb: MAX_TEXT_FILE_BYTES / (1024 * 1024),
    searcher: () => {
      const worker = runtime.startWorker(searchTexts.toString());
      return {
        run: async (input, timeoutMs) => {
          const out = await worker.run(input, timeoutMs);
          return out === "timeout" ? out : (out.value as SearchResult[]);
        },
        close: () => worker.close(),
      };
    },
  };
}

export interface GrepFlags {
  fixed: boolean;
  ignoreCase: boolean;
  word: boolean;
  tests: boolean;
  files: boolean;
  limit?: number | undefined;
  offset?: number | undefined;
  /** The command to suggest when nothing is found: the pattern held `\|` (see `alternationHint`). */
  alternation?: string | undefined;
}

/** The pattern, ready for `searchTexts`: plain data, so it can go to a worker. */
export interface Matcher {
  /** Source and flags of the regex matched against each line. */
  source: string;
  flags: string;
  /**
   * True when a whole-text test of the same regex with the `m` flag may skip a text with no
   * match; false for a pattern that looks around (a line edge may differ).
   */
  precheck: boolean;
}

/** Letters, digits and `_` in any script: what `-w` takes as a word character, as ripgrep. */
const WORD_CHAR = "[\\p{L}\\p{N}_]";

/**
 * The pattern as a JavaScript regex with the `u` flag (an unknown escape such as `\A` is an
 * error, not a literal); `-F` escapes it, `-w` puts word bounds around it, `-i` ignores case.
 */
export function compilePattern(
  pattern: string,
  opts: { fixed: boolean; ignoreCase: boolean; word: boolean },
): Matcher | { error: string } {
  const body = opts.fixed ? escapeRegExp(pattern) : pattern;
  const flags = opts.ignoreCase ? "iu" : "u";
  try {
    // The pattern alone first, so the reason names the pattern, not the word bounds.
    new RegExp(body, flags);
    const source = opts.word ? `(?<!${WORD_CHAR})(?:${body})(?!${WORD_CHAR})` : body;
    new RegExp(source, flags);
    const lookaround = opts.word || (!opts.fixed && /\(\?<?[=!]/.test(pattern));
    return { source, flags, precheck: !lookaround };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const reason = msg.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, "");
    return { error: invalidPattern(pattern, reason) };
  }
}

/** Texts to search with one matcher. */
export interface SearchInput {
  matcher: Matcher;
  texts: readonly string[];
}

/** The hits of one text, in line order, or `binary` for a text with a NUL byte and a match. */
export type SearchResult = GrepHit[] | "binary";

/**
 * The lines of each text with a match, the first match of each line. Lines end at `\r\n`,
 * `\r` or `\n` (as the language server counts them); a final line break ends the last line
 * and starts no empty one (as ripgrep); a BOM is not part of line 1.
 *
 * Self-contained: it runs in a worker from its source, so it uses no outer names.
 */
export function searchTexts(input: SearchInput): SearchResult[] {
  const { source, flags, precheck } = input.matcher;
  const re = new RegExp(source, flags);
  const whole = precheck ? new RegExp(source, `${flags}m`) : undefined;
  const out: SearchResult[] = [];
  for (const raw of input.texts) {
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    if (whole && !whole.test(text)) {
      out.push([]);
      continue;
    }
    const lines = text.split(/\r\n|\r|\n/);
    if (lines[lines.length - 1] === "") lines.pop();
    if (text.includes("\u0000")) {
      out.push(lines.some((l) => re.test(l)) ? "binary" : []);
      continue;
    }
    const hits: GrepHit[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] as string;
      const r = re.exec(line);
      if (r) hits.push({ line: i + 1, text: line, column: r.index, length: r[0].length });
    }
    out.push(hits);
  }
  return out;
}

/** The hits of one text (see `searchTexts`); none for a binary text. */
export function searchText(text: string, m: Matcher): GrepHit[] {
  const [r] = searchTexts({ matcher: m, texts: [text] });
  return r === undefined || r === "binary" ? [] : r;
}

/**
 * Hits of one file grouped by the smallest symbol that holds each line (the rule of `groot
 * at`), or `top level`. In a code file, a one-line symbol with no symbol around it is `top
 * level` too: its header would only repeat the hit line. A structure-only file keeps it: its
 * entry names what the line does not (a JSON key path, one CSS rule of several on the line).
 * Groups are in the order of their first hit.
 */
export function groupHits(
  nodes: OutlineData["nodes"],
  hits: readonly GrepHit[],
  code: boolean,
): GrepGroup[] {
  const groups = new Map<
    string,
    { symbol?: GrepGroup["symbol"]; parent?: GrepGroup["parent"]; hits: GrepHit[] }
  >();
  for (const h of hits) {
    const around = enclosingSymbol(nodes, h.line, h.column);
    const found =
      code && around && !around.parent && around.symbol.endLine <= around.symbol.startLine
        ? undefined
        : around;
    const key = found
      ? `${found.symbol.startLine}\0${found.symbol.line}\0${found.symbol.name}`
      : "";
    let g = groups.get(key);
    if (!g) {
      g = found ? { symbol: found.symbol, parent: found.parent, hits: [] } : { hits: [] };
      groups.set(key, g);
    }
    g.hits.push(h);
  }
  return [...groups.values()].map((g) =>
    g.symbol
      ? {
          symbol: pick(g.symbol),
          ...(g.parent ? { parent: pick(g.parent) } : {}),
          hits: g.hits,
        }
      : { hits: g.hits },
  );
}

const pick = (n: { label: string; name: string; startLine: number; endLine: number }) => ({
  label: n.label,
  name: n.name,
  startLine: n.startLine,
  endLine: Math.max(n.startLine, n.endLine),
});

interface Searched {
  /** Path relative to the root. */
  rel: string;
  abs: string;
  code: boolean;
  /** Not code, but groot parses its structure itself (see `GrepFiles.isStructured`). */
  structured: boolean;
  test: boolean;
  /** The folder the provider skips that holds the file, when no path argument named it. */
  skippedDir?: string | undefined;
  /** A code or structured file with a very long line: no symbols are asked for it. */
  longLine?: boolean;
  hits: GrepHit[];
}

const fail = (stderr: string): ShellOutput => ({ stdout: "", stderr, code: 1 });

/** Display order: TS/JS before other files, non-test before test files, then by path. */
function order(a: Searched, b: Searched): number {
  return (
    Number(b.code) - Number(a.code) ||
    Number(a.test) - Number(b.test) ||
    (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)
  );
}

/** Runs `groot grep`. Exit 0 with an answer (`no hits` is one), 1 on an error. */
export async function grepCommand(
  deps: ShellDeps,
  root: string,
  pattern: string,
  paths: readonly string[],
  flags: GrepFlags,
): Promise<ShellOutput> {
  const g = deps.grep;
  if (!g) return fail("grep is not available in this build");
  const matcher = compilePattern(pattern, flags);
  if ("error" in matcher) return fail(matcher.error);

  // The scope: the given files and folders, else the working directory.
  const folders: { abs: string; typed: string }[] = [];
  const files: string[] = [];
  for (const typed of paths.length > 0 ? paths : ["."]) {
    const abs = resolve(deps.cwd, typed);
    if (!(await deps.exists(abs))) return fail(fileNotFound(typed));
    if (deps.isFile ? await deps.isFile(abs) : false) files.push(abs);
    else folders.push({ abs, typed });
  }
  const listing = await g.list(root);
  const unnamed: { rel: string; dir: string }[] = [];
  const chosen = new Map<string, Searched>();
  const add = (rel: string, code: boolean, test: boolean, skippedDir?: string) => {
    if (chosen.has(rel)) return;
    const abs = resolve(root, rel);
    const structured = !code && g.isStructured?.(abs) === true;
    chosen.set(rel, { rel, abs, code, structured, test, skippedDir, hits: [] });
  };
  // A file given by name is searched even when git or groot would leave it out (as ripgrep
  // does), and even when it is a test file.
  for (const abs of files)
    add(isInside(abs, root) ? relative(root, abs) : abs, g.isCode(abs), false);
  let folderCapped = false;
  const unread = (listing.unread ?? [])
    .map((rel) => resolve(root, rel))
    .filter((abs) => folders.some((f) => isInside(abs, f.abs)));
  for (const folder of folders) {
    const before = chosen.size;
    for (const [list, code] of [
      [listing.code, true],
      [listing.other, false],
    ] as const)
      for (const rel of list)
        if (isInside(resolve(root, rel), folder.abs)) add(rel, code, g.isTest(rel));
    // Files in a folder the provider skips (`build`) that git keeps: searched only when the
    // argument is that folder or inside it; else counted in a note.
    for (const { path: rel, dir } of listing.skipped ?? []) {
      if (!isInside(resolve(root, rel), folder.abs)) continue;
      if (isInside(folder.abs, resolve(root, dir))) add(rel, g.isCode(rel), g.isTest(rel));
      else unnamed.push({ rel, dir });
    }
    // A folder the listing leaves out (`node_modules/x`, a gitignored folder), named as an
    // argument: walked on its own, as a file named as an argument is searched.
    if (
      g.listFolder &&
      paths.length > 0 &&
      chosen.size === before &&
      folder.abs !== root &&
      isInside(folder.abs, root) &&
      !listedUnder(chosen, root, folder.abs)
    ) {
      const own = await g.listFolder(folder.abs);
      for (const [list, code] of [
        [own.code, true],
        [own.other, false],
      ] as const)
        for (const rel of list) {
          const inRoot = relative(root, resolve(folder.abs, rel));
          add(inRoot, code, g.isTest(inRoot));
        }
      if (own.walkCapped) folderCapped = true;
      unread.push(...(own.unread ?? []).map((rel) => resolve(folder.abs, rel)));
    }
    // A folder argument with nothing kept under it is a mistake, not "no hits".
    if (paths.length > 0 && chosen.size === before && !listedUnder(chosen, root, folder.abs))
      return fail(
        isInside(folder.abs, root) ? nothingToSearch(folder.typed) : outsideWorkspace(folder.typed),
      );
  }

  const notes: GrepNotes = {};
  const shownDirs = (xs: readonly { dir: string }[]) => [
    ...new Set(xs.map((x) => fromCwd(deps.cwd, resolve(root, x.dir)))),
  ];
  const fresh = [...new Map(unnamed.map((u) => [u.rel, u])).values()].filter(
    (u) => !chosen.has(u.rel),
  );
  if (fresh.length > SKIPPED_READ_MAX)
    notes.skippedUnread = { files: fresh.length, dirs: shownDirs(fresh) };
  else for (const u of fresh) add(u.rel, g.isCode(u.rel), g.isTest(u.rel), u.dir);
  const large: string[] = [];
  const binary: string[] = [];
  const shown = (abs: string) => fromCwd(deps.cwd, abs);
  const all = [...chosen.values()].sort(order);
  const searcher = (g.searcher ?? (() => inProcessSearcher))();
  // Only the time in the worker counts toward the bound, not the reads.
  let spent = 0;
  try {
    for (let i = 0; i < all.length; i += READ_BATCH) {
      const batch: Searched[] = [];
      const texts: string[] = [];
      for (const [k, read] of (
        await Promise.all(all.slice(i, i + READ_BATCH).map((f) => g.read(f.abs)))
      ).entries()) {
        const f = all[i + k] as Searched;
        if ("text" in read) {
          if ((f.code || f.structured) && hasLongLine(read.text)) f.longLine = true;
          batch.push(f);
          texts.push(read.text);
        } else if (read.why === "large") large.push(shown(f.abs));
        else if (read.why === "unread") {
          if (files.includes(f.abs)) return fail(couldNotRead(shown(f.abs)));
          unread.push(f.abs);
        }
      }
      if (texts.length === 0) continue;
      const started = Date.now();
      const res = await searcher
        .run({ matcher, texts }, Math.max(1, SEARCH_TIMEOUT_MS - spent))
        .catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
      if (res !== "timeout" && !Array.isArray(res)) return fail(`the search failed: ${res.error}`);
      spent += Date.now() - started;
      if (res === "timeout") return fail(searchStopped(pattern, SEARCH_TIMEOUT_MS / 1000));
      for (const [k, r] of res.entries()) {
        const f = batch[k] as Searched;
        if (r === "binary") binary.push(shown(f.abs));
        else f.hits = r;
      }
    }
  } finally {
    searcher.close();
  }
  if (large.length > 0) notes.large = { files: large, mb: g.maxMb };
  if (binary.length > 0) notes.binary = binary;
  if (unread.length > 0) notes.unread = [...new Set(unread)].sort().map(shown);
  if (listing.walkCapped || folderCapped) notes.walkCapped = g.walkLimit;

  // Left out, each with a note: files under a skipped folder, then test files.
  const withHits = all.filter((f) => f.hits.length > 0);
  const count = (fs: readonly Searched[]) => fs.reduce((n, f) => n + f.hits.length, 0);
  const inSkipped = withHits.filter((f) => f.skippedDir !== undefined);
  if (inSkipped.length > 0)
    notes.skipped = {
      hits: count(inSkipped),
      files: inSkipped.length,
      dirs: shownDirs(inSkipped.map((f) => ({ dir: f.skippedDir as string }))),
    };
  const rest = withHits.filter((f) => f.skippedDir === undefined);
  const kept = flags.tests ? rest : rest.filter((f) => !f.test);
  if (!flags.tests) {
    const left = rest.filter((f) => f.test);
    if (left.length > 0) notes.tests = { hits: count(left), files: left.length };
  }
  const total = count(kept);
  if (total === 0 && flags.alternation) notes.alternation = flags.alternation;
  const limit = flags.limit ?? GREP_LIMIT;
  const offset = flags.offset ?? 0;
  const exit = (stdout: string): ShellOutput => ({ stdout, stderr: "", code: 0 });

  if (flags.files)
    return exit(
      formatGrepFiles({
        total,
        files: kept.length,
        offset,
        page: kept
          .slice(offset, offset + limit)
          .map((f) => ({ path: shown(f.abs), code: f.code, hits: f.hits.length })),
        notes,
      }),
    );

  // The page, by hit: files in display order, hits in line order.
  const page: { file: Searched; hits: GrepHit[] }[] = [];
  let skip = offset;
  let room = limit;
  let moreHits = 0;
  let moreFiles = 0;
  for (const f of kept) {
    const from = Math.min(skip, f.hits.length);
    skip -= from;
    const take = f.hits.slice(from, from + room);
    room -= take.length;
    if (take.length > 0) page.push({ file: f, hits: take });
    const rest = f.hits.length - from - take.length;
    if (rest > 0 && skip === 0) {
      moreHits += rest;
      moreFiles++;
    }
  }

  // Symbols for the TS/JS files of the page, at most `STRUCTURE_FILES` of them, and for the
  // files groot parses itself (no server, so no bound); none for a file with a long line.
  const codeFiles = page.filter((p) => p.file.code && !p.file.longLine).map((p) => p.file.abs);
  const parsed = page.filter((p) => p.file.structured && !p.file.longLine).map((p) => p.file.abs);
  const longLines = page.filter((p) => p.file.longLine).map((p) => shown(p.file.abs));
  if (longLines.length > 0) notes.longLines = longLines;
  const withSymbols = [...codeFiles.slice(0, STRUCTURE_FILES), ...parsed];
  const outlines = new Map<string, OutlineData | undefined>();
  const outline = async (abs: string) => {
    // A call that throws (a server crash) is a file without symbols, as one that fails.
    const res = await deps.core
      .run("outline", { file: abs }, { root, cwd: deps.cwd })
      .catch(() => undefined);
    outlines.set(abs, !res || res.isError ? undefined : (res.data as OutlineData | undefined));
  };
  // The first call starts the server alone; the rest share it.
  if (withSymbols.length > 0) await outline(withSymbols[0] as string);
  for (let i = 1; i < withSymbols.length; i += OUTLINE_BATCH)
    await Promise.all(withSymbols.slice(i, i + OUTLINE_BATCH).map(outline));
  if (codeFiles.length > STRUCTURE_FILES)
    notes.unstructured = { files: codeFiles.length - STRUCTURE_FILES, bound: STRUCTURE_FILES };
  const failed = withSymbols.filter((abs) => outlines.get(abs) === undefined).length;
  if (failed > 0) notes.failed = failed;

  const out: GrepFile[] = page.map(({ file, hits }) => {
    const data = outlines.get(file.abs);
    return {
      path: shown(file.abs),
      code: file.code,
      hits,
      ...(data ? { groups: groupHits(data.nodes, hits, file.code) } : {}),
    };
  });
  return exit(
    formatGrep({
      total,
      files: kept.length,
      offset,
      page: out,
      more: { hits: moreHits, files: moreFiles },
      notes,
    }),
  );
}

/** True when some kept file was already chosen under `folder` (by an earlier argument). */
function listedUnder(chosen: ReadonlyMap<string, Searched>, root: string, folder: string): boolean {
  for (const rel of chosen.keys()) if (isInside(resolve(root, rel), folder)) return true;
  return false;
}
