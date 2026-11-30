import type { ServerHandle } from "../lsp/server-handle";
import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { join, relative } from "./paths";

export const MAX_DEPENDENT_FILES = 12;
export const MAX_WALKED_FILES = 50_000;
export const MAX_FILE_BYTES = 1_000_000;
const BATCH = 64;

export interface DependentsResult {
  /** Files opened by this step. */
  opened: number;
  /** True when the 12-file cap or the walk limit cut the list. */
  capped: boolean;
  /**
   * Files that use the identifier, in projects this step did not load (cut by the 12-file
   * cap), with their mention counts. Relative paths, in walk order.
   */
  unsearched: readonly UnsearchedFile[];
  /** Time spent in the extra readiness wait, 0 when nothing was opened. */
  ms: number;
  /** False when that wait hit the readiness cap. */
  ready: boolean;
}

export interface UnsearchedFile {
  path: string;
  mentions: number;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface TreeScan {
  /** Relative directories ("" is the root) that hold a project marker. */
  projectDirs: ReadonlySet<string>;
  /** Relative paths of the files the provider claims, in walk order. */
  candidates: readonly string[];
  /** True when the walk limit cut the scan. */
  walkCapped: boolean;
}

/** Walks `root` once for the provider's source files and project markers. */
export async function scanTree(
  runtime: Runtime,
  provider: LanguageProvider,
  root: string,
): Promise<TreeScan> {
  const ignored = new Set(provider.ignoredDirs);
  const markers = new Set(provider.projectMarkers);

  const projectDirs = new Set<string>();
  const candidates: string[] = []; // relative paths of files with the right extension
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
            () => ({ rel, entries: [] }),
          ),
        ),
      );
      for (const { rel, entries } of lists) {
        for (const e of entries) {
          const path = rel === "" ? e.name : `${rel}/${e.name}`;
          if (e.isDirectory) {
            if (!ignored.has(e.name)) next.push(path);
          } else if (e.isFile) {
            if (markers.has(e.name)) projectDirs.add(rel);
            if (provider.languageIdFor(e.name) !== undefined) {
              if (++walked > MAX_WALKED_FILES) {
                walkCapped = true;
                break;
              }
              candidates.push(path);
            }
          }
        }
        if (walkCapped) break;
      }
    }
    level = next;
  }

  return { projectDirs, candidates, walkCapped };
}

/**
 * Cross-project queries need every project that uses a symbol to be loaded. This scans the
 * server root for the identifier, opens one file per project that has no open document yet,
 * then waits for readiness again.
 */
export async function openDependents(
  runtime: Runtime,
  handle: ServerHandle,
  identifier: string,
  signal?: AbortSignal,
): Promise<DependentsResult> {
  const { provider, root } = handle;
  const word = new RegExp(`(?<![\\w$])${escapeRegExp(identifier)}(?![\\w$])`, "g");
  const { projectDirs, candidates, walkCapped } = await scanTree(runtime, provider, root);

  const isProjectDir = (dir: string) => projectDirs.has(dir);
  const isolated = (await provider.isolatedDirs?.(runtime, root, projectDirs)) ?? new Set<string>();
  const keyOf = (rel: string) => provider.projectKey(rel, isProjectDir, (d) => isolated.has(d));
  const openGroups = new Set<string>();
  for (const p of handle.openPaths()) openGroups.add(keyOf(relative(root, p)));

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
    const found = await Promise.all(
      batch.map(async ({ rel }) => {
        const abs = join(root, rel);
        try {
          const st = await runtime.stat(abs);
          if (!st || st.size > MAX_FILE_BYTES) return 0;
          const text = await runtime.readFile(abs);
          return text.includes(identifier) ? (text.match(word)?.length ?? 0) : 0;
        } catch {
          return 0;
        }
      }),
    );
    batch.forEach((c, k) => {
      const mentions = found[k] ?? 0;
      if (mentions > 0 && !picks.has(c.key))
        picks.set(c.key, { rel: c.rel, path: c.rel, mentions });
    });
  }
  const all = [...picks.values()];
  const chosen = all.slice(0, MAX_DEPENDENT_FILES);
  const unsearched = all
    .slice(MAX_DEPENDENT_FILES)
    .map(({ path, mentions }) => ({ path, mentions }));
  const capped = unsearched.length > 0 || walkCapped;

  if (chosen.length === 0) return { opened: 0, capped, unsearched, ms: 0, ready: true };
  for (const { rel } of chosen) await handle.open(join(root, rel));
  const ready = await handle.waitReady(signal);
  return { opened: chosen.length, capped, unsearched, ms: ready.ms, ready: ready.ready };
}
