import { MissingFileError } from "../lsp/document-store";
import type { ServerHandle } from "../lsp/server-handle";
import type { DirListing, LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { extname, join, relative } from "./paths";
import { isGone, readSource } from "./source-text";

export const MAX_DEPENDENT_FILES = 12;
export const MAX_WALKED_FILES = 50_000;
const BATCH = 64;
/** Open documents kept free for the call's own files (the target, the declaration). */
const OPEN_MARGIN = 2;

export interface DependentsResult {
  /** Files opened by this step. */
  opened: number;
  /** True when the file cap or the walk limit cut the list. */
  capped: boolean;
  /** True when the walk limit cut the scan: files past it were never read. */
  walkCapped: boolean;
  /**
   * Files that use the identifier, in projects that are not loaded after this step (cut by
   * the file cap or the open-file limit, or closed meanwhile), with their mention counts.
   * Relative paths: groups with a project config first, then isolated files, by path.
   */
  unsearched: readonly UnsearchedFile[];
  /**
   * True when more files must stay open at once than the open-file limit allows (the open
   * isolated files that use the name plus one per unloaded group), so repeat calls cannot
   * load them all.
   */
  tooMany: boolean;
  /** Time spent in the extra readiness wait, 0 when nothing was opened. */
  ms: number;
  /** False when that wait hit the readiness cap. */
  ready: boolean;
}

export interface UnsearchedFile {
  path: string;
  /** 0: the file is over the size limit of the scan, so it may use the name. */
  mentions: number;
}

export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Global regex for `identifier` as a whole word: what counts as a use of the name. */
export const wordRegex = (identifier: string): RegExp =>
  new RegExp(`(?<![\\w$])${escapeRegExp(identifier)}(?![\\w$])`, "g");

export interface TreeScan {
  /** Relative directories ("" is the root) that hold a project marker. */
  projectDirs: ReadonlySet<string>;
  /** Relative paths of the files the provider claims, in walk order. */
  candidates: readonly string[];
  /** Entry names of each project directory. */
  listings: ReadonlyMap<string, DirListing>;
  /**
   * Relative paths of the other kept files (not claimed by the provider), in walk order; empty
   * unless the scan was asked for them (`ScanOptions.others`).
   */
  others: readonly string[];
  /**
   * Relative paths of the files not claimed by the provider whose extension is one of
   * `ScanOptions.extensions`, in walk order; empty without that option.
   */
  extra: readonly string[];
  /**
   * Files git keeps (tracked, or untracked and not ignored) under a folder the provider skips
   * (`dist`, `build`…), with that folder, for a text search to say what it left out; empty unless
   * the scan was asked for `others` and the root is in a git work tree.
   */
  skipped: readonly { path: string; dir: string }[];
  /** Relative paths of the folders that are there but cannot be read. */
  unread: readonly string[];
  /** True when the walk limit cut the scan. */
  walkCapped: boolean;
}

export interface ScanOptions {
  /** Also list the files the provider does not claim; they count toward the walk limit. */
  others?: boolean;
  /**
   * Also list the unclaimed files with one of these extensions (lower case, with the dot) as
   * `extra`; they count toward the walk limit.
   */
  extensions?: readonly string[];
}

/** What git keeps (see `Runtime.gitFileList`), ready for the walk. */
interface GitKept {
  files: ReadonlySet<string>;
  /** Folders with a kept file below them. */
  dirs: ReadonlySet<string>;
  /** Nested repositories and submodules: their files are not listed, so the walk keeps them all. */
  opaque: ReadonlySet<string>;
}

/**
 * The key both sides are compared by. Git lists names in NFC (on macOS,
 * `core.precomposeUnicode`) while a folder listing gives them as stored; and on a case-insensitive
 * disk the index may keep a name whose case was changed on disk only. A case-folded match keeps a
 * file at worst, as the walk without git did.
 */
const nfc = (path: string) => path.normalize("NFC").toLowerCase();

function gitKept(list: readonly string[]): GitKept {
  const files = new Set<string>();
  const dirs = new Set<string>();
  const opaque = new Set<string>();
  for (const listed of list) {
    const entry = nfc(listed);
    if (entry.endsWith("/")) opaque.add(entry.slice(0, -1));
    else files.add(entry);
    // A path listed as a file may be a submodule: the walk tells (a folder with a listed name).
    for (let i = entry.indexOf("/"); i >= 0; i = entry.indexOf("/", i + 1))
      dirs.add(entry.slice(0, i));
  }
  return { files, dirs, opaque };
}

/**
 * Walks `root` once for the provider's source files and project markers. In a git work tree it
 * skips what git ignores (`.gitignore` and the other standard rules), on top of the provider's
 * ignored folders; without git it walks as before.
 */
export async function scanTree(
  runtime: Runtime,
  provider: LanguageProvider,
  root: string,
  opts: ScanOptions = {},
): Promise<TreeScan> {
  const ignored = new Set(provider.ignoredDirs);
  const markers = new Set(provider.projectMarkers);
  const list = await runtime.gitFileList(root);
  const kept = list && gitKept(list);
  /** Folders whose whole subtree is kept (nested repositories, submodules). */
  const whole = new Set<string>();
  const keepDir = (rel: string, path: string) => {
    if (!kept) return true;
    const key = nfc(path);
    if (whole.has(rel) || kept.opaque.has(key) || (kept.files.has(key) && !kept.dirs.has(key))) {
      whole.add(path);
      return true;
    }
    return kept.dirs.has(key);
  };
  const keepFile = (rel: string, path: string) =>
    !kept || whole.has(rel) || kept.files.has(nfc(path));

  const projectDirs = new Set<string>();
  const listings = new Map<string, DirListing>();
  const candidates: string[] = []; // relative paths of files with the right extension
  const others: string[] = [];
  const extra: string[] = [];
  const unread: string[] = [];
  const extraExts = new Set(opts.extensions ?? []);
  let walked = 0;
  let walkCapped = false;
  // Level by level, with parallel readdir: a serial walk is 2.5x slower on large trees.
  let level: string[] = [""];
  while (level.length > 0 && !walkCapped) {
    const next: string[] = [];
    for (let i = 0; i < level.length && !walkCapped; i += BATCH) {
      const lists = await Promise.all(
        level.slice(i, i + BATCH).map((rel) =>
          runtime.readdir(rel === "" ? root : join(root, rel)).then(
            (entries) => ({ rel, entries }),
            (e: unknown) => {
              if (!isGone(e)) unread.push(rel);
              return { rel, entries: [] };
            },
          ),
        ),
      );
      for (const { rel, entries } of lists) {
        for (const e of entries) {
          const path = rel === "" ? e.name : `${rel}/${e.name}`;
          if (e.isDirectory) {
            if (!ignored.has(e.name) && keepDir(rel, path)) next.push(path);
          } else if (e.isFile && keepFile(rel, path)) {
            if (markers.has(e.name)) projectDirs.add(rel);
            const claimed = provider.languageIdFor(e.name) !== undefined;
            const isExtra = !claimed && extraExts.size > 0 && extraExts.has(extname(e.name));
            if (claimed || opts.others || isExtra) {
              if (++walked > MAX_WALKED_FILES) {
                walkCapped = true;
                break;
              }
              if (claimed) candidates.push(path);
              else {
                if (opts.others) others.push(path);
                if (isExtra) extra.push(path);
              }
            }
          }
        }
        if (walkCapped) break;
        if (projectDirs.has(rel)) {
          listings.set(rel, {
            files: entries.filter((e) => e.isFile).map((e) => e.name),
            dirs: entries.filter((e) => e.isDirectory).map((e) => e.name),
          });
        }
      }
    }
    level = next;
  }

  const skipped: { path: string; dir: string }[] = [];
  if (opts.others && list)
    for (const path of list) {
      if (path.endsWith("/")) continue;
      const parts = path.split("/");
      const at = parts.findIndex((p, i) => i < parts.length - 1 && ignored.has(p));
      if (at >= 0) skipped.push({ path, dir: parts.slice(0, at + 1).join("/") });
    }

  return { projectDirs, candidates, others, extra, skipped, unread, listings, walkCapped };
}

/**
 * True when the provider isolates every source file of the root (for TS: no tsconfig.json or
 * jsconfig.json anywhere). There is no project to load then: an open adds one file to what the
 * server sees, so only the open-file limit bounds the opens of one call, not the file cap
 * (that cap bounds project loads). A one-shot shell call could not "repeat the call" either.
 */
export function everyFileIsolated(
  candidates: readonly string[],
  isolated: (relPath: string) => boolean,
): boolean {
  return candidates.length > 0 && candidates.every(isolated);
}

/**
 * Cross-project queries need every project that uses a symbol to be loaded. This scans the
 * server root for the identifier, opens one file per project that has no open document yet,
 * then waits for readiness again.
 *
 * An isolated file (see `LanguageProvider.fileScope`) is seen by the server only while it is
 * open, so it is a group of its own. Open ones that use the name are touched first, and new
 * opens stay within the open-file limit, so no needed document is closed; groups left out are
 * reported as unsearched.
 */
export async function openDependents(
  runtime: Runtime,
  handle: ServerHandle,
  identifier: string,
  signal?: AbortSignal,
  maxFiles = MAX_DEPENDENT_FILES,
): Promise<DependentsResult> {
  const { provider, root } = handle;
  const word = wordRegex(identifier);
  const scan = await scanTree(runtime, provider, root);
  const { projectDirs, candidates, walkCapped } = scan;

  const isProjectDir = (dir: string) => projectDirs.has(dir);
  const test = await provider.fileScope?.(runtime, root, scan);
  // Memoized: a file is asked about more than once, and a test may walk its folders.
  const scopes = new Map<string, boolean>();
  const solo = (rel: string): boolean => {
    if (!test) return false;
    let isolated = scopes.get(rel);
    if (isolated === undefined) {
      isolated = test(rel) === "isolated";
      scopes.set(rel, isolated);
    }
    return isolated;
  };
  const keyOf = (rel: string) =>
    solo(rel) ? `solo:${rel}` : provider.projectKey(rel, isProjectDir);

  /** Undefined: no use. A file too large to read counts as a use, with 0 known mentions. */
  const mentionsIn = async (rel: string): Promise<number | undefined> => {
    const read = await readSource(runtime, join(root, rel));
    if (!("text" in read)) return read.why === "large" ? 0 : undefined;
    if (!read.text.includes(identifier)) return undefined;
    return read.text.match(word)?.length;
  };

  const openGroups = new Set<string>();
  const openSolo: string[] = [];
  for (const p of handle.openPaths()) {
    const rel = relative(root, p);
    openGroups.add(keyOf(rel));
    if (solo(rel)) openSolo.push(rel);
  }
  // Open isolated files that use the name must stay open for a complete answer.
  const soloCounts = await Promise.all(openSolo.map(mentionsIn));
  const keep = openSolo.flatMap((rel, k) => {
    const mentions = soloCounts[k];
    return mentions === undefined ? [] : [{ rel, path: rel, mentions }];
  });

  // Only files of groups with no open document can add a pick, so only those are read.
  // Sorted order plus "first match per group wins" keeps the picks deterministic.
  const todo = candidates
    .map((rel) => ({ rel, key: keyOf(rel) }))
    .filter((c) => !openGroups.has(c.key))
    .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const picks = new Map<string, UnsearchedFile & { rel: string }>();
  for (let i = 0; i < todo.length; i += BATCH) {
    if (signal?.aborted) break;
    const batch = todo.slice(i, i + BATCH).filter((c) => !picks.has(c.key));
    const found = await Promise.all(batch.map(({ rel }) => mentionsIn(rel)));
    batch.forEach((c, k) => {
      const mentions = found[k];
      if (mentions !== undefined && !picks.has(c.key))
        picks.set(c.key, { rel: c.rel, path: c.rel, mentions });
    });
  }
  // Groups with a project config first: one file loads a whole project, so a package with
  // many isolated test files does not push other packages past the cap.
  const all = [...picks.values()];
  const ordered = [...all.filter((p) => !solo(p.rel)), ...all.filter((p) => solo(p.rel))];
  // Kept files, new picks and the call's own files must fit the open-file limit together:
  // a new open past it would close the oldest documents, the call's target among them.
  const room = Math.max(0, handle.maxDocs - OPEN_MARGIN - keep.length);
  const cap = test && everyFileIsolated(candidates, solo) ? room : maxFiles;
  const chosen = ordered.slice(0, Math.min(cap, room));
  const tooMany = keep.length + all.length + OPEN_MARGIN > handle.maxDocs;

  const gone = new Set<string>();
  if (chosen.length > 0) {
    for (const { rel } of keep) {
      try {
        await handle.open(join(root, rel));
      } catch (e) {
        // Deleted since the read: nothing left to search there.
        if (!(e instanceof MissingFileError)) throw e;
        gone.add(rel);
      }
    }
  }
  let opened = 0;
  for (const { rel } of chosen) {
    try {
      await handle.open(join(root, rel));
      opened++;
    } catch (e) {
      if (!(e instanceof MissingFileError)) throw e;
      gone.add(rel);
    }
  }
  // A parallel call may still have closed some isolated files: those are not searched.
  const lost = [...keep, ...chosen.filter((p) => solo(p.rel))].filter(
    (f) => !gone.has(f.rel) && !handle.isOpen(join(root, f.rel)),
  );
  const unsearched = [...ordered.slice(chosen.length), ...lost].map(({ path, mentions }) => ({
    path,
    mentions,
  }));
  const capped = unsearched.length > 0 || walkCapped;
  const base = { capped, walkCapped, unsearched, tooMany };

  if (opened === 0) return { opened: 0, ms: 0, ready: true, ...base };
  const ready = await handle.waitReady(signal);
  return { opened, ms: ready.ms, ready: ready.ready, ...base };
}
