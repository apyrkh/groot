import { MAX_OPEN_DOCS, MissingFileError } from "../lsp/document-store";
import type { ServerHandle } from "../lsp/server-handle";
import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { everyFileIsolated, MAX_FILE_BYTES, type TreeScan, wordRegex } from "./dependents";
import { join, relative } from "./paths";

const BATCH = 64;

/** Most projects one call opens a file in. A repeat call goes on with the rest. */
export const MAX_WARM_PROJECTS = 16;

export interface WarmResult {
  /** Projects found in the workspace. */
  projects: number;
  /** Projects that have an open document now. */
  loaded: number;
  /** Files opened by this step. */
  opened: number;
  /** True when the cap or the walk limit left projects (or files) unloaded. */
  capped: boolean;
  /** `capped` without the query files: only projects or the scan limit left something out. */
  projectsCapped: boolean;
  /** True when the open-file limit left projects unloaded, so a repeat call loads no more. */
  full: boolean;
  /** False when the readiness wait after opening hit its cap. */
  ready: boolean;
  /** Time spent in that wait, 0 when nothing was opened. */
  ms: number;
  /**
   * In a root where every file is isolated: files whose text holds the query but that stay
   * unopened at the open-file limit, so their symbols are not searched. Missing otherwise.
   */
  filesLeft?: number;
}

/** The query text the warm-up looks for in isolated files, and the runtime to read them. */
export interface WarmQuery {
  runtime: Runtime;
  text: string;
}

const depth = (rel: string) => rel.split("/").length;

/**
 * Warm-up order: files a project config often leaves out last, then shallow files first (the
 * main project of a repo tends to sit near the root), then by path.
 */
function ranked(provider: LanguageProvider, scan: TreeScan): string[] {
  const aux = (rel: string) => (provider.auxiliaryFile?.(rel) ? 1 : 0);
  return [...scan.candidates].sort(
    (a, b) => aux(a) - aux(b) || depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0),
  );
}

/** The file a server is started with when the call has no file: the first in warm-up order. */
export function anchorFile(provider: LanguageProvider, scan: TreeScan): string | undefined {
  return ranked(provider, scan)[0];
}

/**
 * Makes a workspace-wide query find symbols of every package. A server that searches only
 * loaded projects (`workspaceSymbolPerProject`) gets one file per project that has no open
 * document yet, up to the cap and never past the open-file limit (so the warm-up closes no
 * document); any other server gets one file, as it needs at least one. Picks follow the
 * warm-up order, so a repeat call is deterministic.
 */
export async function warmProjects(
  handle: ServerHandle,
  scan: TreeScan,
  signal?: AbortSignal,
  query?: WarmQuery,
): Promise<WarmResult> {
  const { provider, root } = handle;
  const isProjectDir = (dir: string) => scan.projectDirs.has(dir);
  const keyOf = (rel: string) => provider.projectKey(rel, isProjectDir);

  const firstOf = new Map<string, string>();
  for (const rel of ranked(provider, scan)) {
    const key = keyOf(rel);
    if (!firstOf.has(key)) firstOf.set(key, rel);
  }
  const open = handle.openPaths();
  const openGroups = new Set(open.map((p) => keyOf(relative(root, p))));
  const todo = [...firstOf].filter(([key]) => !openGroups.has(key)).map(([, rel]) => rel);

  const perProject = handle.workspaceSymbolPerProject;
  const room = Math.max(0, MAX_OPEN_DOCS - open.length);
  const want = perProject ? Math.min(MAX_WARM_PROJECTS, room) : open.length === 0 ? 1 : 0;
  const chosen = todo.slice(0, want);
  const left = perProject ? todo.length - chosen.length : 0;

  let opened = 0;
  for (const rel of chosen) {
    try {
      await handle.open(join(root, rel));
      opened++;
    } catch (e) {
      // Deleted since the scan: that project stays unloaded, the others still count.
      if (!(e instanceof MissingFileError)) throw e;
    }
  }
  const failed = chosen.length - opened;
  const matches = query ? await openQueryFiles(handle, scan, query, signal) : undefined;
  const all = opened + (matches?.opened ?? 0);
  const ready = all > 0 ? await handle.waitReady(signal) : { ready: true, ms: 0 };
  const projectsCapped = left > 0 || (perProject && (scan.walkCapped || failed > 0));
  return {
    projects: firstOf.size,
    loaded: firstOf.size - left - (perProject ? failed : 0),
    opened: all,
    capped: projectsCapped || Boolean(matches?.left),
    projectsCapped,
    full: left > 0 && chosen.length < MAX_WARM_PROJECTS,
    ...ready,
    ...(matches ? { filesLeft: matches.left } : {}),
  };
}

/**
 * In a root where the provider isolates every file (TS: no tsconfig.json or jsconfig.json), the
 * server sees only open files and what they import, so one file per project finds few symbols.
 * This opens the files whose text holds the query (any case, as servers match names), whole-word
 * matches first, up to the open-file limit. Undefined in any other root: nothing changes there.
 */
async function openQueryFiles(
  handle: ServerHandle,
  scan: TreeScan,
  query: WarmQuery,
  signal?: AbortSignal,
): Promise<{ opened: number; left: number } | undefined> {
  const { provider, root } = handle;
  const needle = query.text.trim();
  if (needle === "" || !provider.fileScope) return undefined;
  const test = await provider.fileScope(query.runtime, root, scan, handle.engineId);
  if (!everyFileIsolated(scan.candidates, (rel) => test(rel) === "isolated")) return undefined;

  const lower = needle.toLowerCase();
  const word = wordRegex(needle);
  const rank = async (rel: string): Promise<number> => {
    const abs = join(root, rel);
    try {
      const st = await query.runtime.stat(abs);
      if (!st || st.size > MAX_FILE_BYTES) return 0;
      const text = await query.runtime.readFile(abs);
      if (!text.toLowerCase().includes(lower)) return 0;
      word.lastIndex = 0;
      return word.test(text) ? 2 : 1;
    } catch {
      return 0;
    }
  };
  const order = ranked(provider, scan);
  const ranks: number[] = [];
  for (let i = 0; i < order.length; i += BATCH) {
    if (signal?.aborted) break;
    ranks.push(...(await Promise.all(order.slice(i, i + BATCH).map(rank))));
  }
  if (signal?.aborted) return undefined;
  const open = new Set(handle.openPaths());
  const hits = order
    .map((rel, k) => ({ rel, r: ranks[k] ?? 0 }))
    .filter((f) => f.r > 0)
    .sort((a, b) => b.r - a.r); // stable: warm-up order within a rank
  const keep = hits.filter((f) => open.has(join(root, f.rel)));
  const found = hits.filter((f) => !open.has(join(root, f.rel)));

  // Open files that hold the query are touched first, so new opens close only other documents
  // (files of an earlier query, say); without that, one broad query would fill the limit for good.
  for (const { rel } of keep) {
    try {
      await handle.open(join(root, rel));
    } catch (e) {
      if (!(e instanceof MissingFileError)) throw e;
    }
  }
  const room = Math.max(0, MAX_OPEN_DOCS - keep.length);
  let opened = 0;
  for (const { rel } of found.slice(0, room)) {
    try {
      await handle.open(join(root, rel));
      opened++;
    } catch (e) {
      if (!(e instanceof MissingFileError)) throw e;
    }
  }
  return { opened, left: Math.max(0, found.length - room) };
}
