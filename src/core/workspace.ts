import { MissingFileError } from "../lsp/document-store";
import type { ServerHandle } from "../lsp/server-handle";
import type { FileScopeTest, LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { everyFileIsolated, type TreeScan, wordRegex } from "./dependents";
import { isInside, join, relative } from "./paths";
import { MAX_TEXT_FILE_BYTES } from "./source-text";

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
 * document). A server that loads projects groot cannot see (`workspaceSymbolQueryProjects`)
 * gets, the same way, one file of each such project whose files hold the query. Any other server
 * gets one file, as it needs at least one. Picks follow the warm-up order, so a repeat call is
 * deterministic.
 */
export async function warmProjects(
  handle: ServerHandle,
  scan: TreeScan,
  signal?: AbortSignal,
  query?: WarmQuery,
  maxProjects = MAX_WARM_PROJECTS,
): Promise<WarmResult> {
  const { provider, root } = handle;
  const isProjectDir = (dir: string) => scan.projectDirs.has(dir);
  const keyOf = (rel: string) => provider.projectKey(rel, isProjectDir);

  const order = ranked(provider, scan);
  const firstOf = new Map<string, string>();
  for (const rel of order) {
    const key = keyOf(rel);
    if (!firstOf.has(key)) firstOf.set(key, rel);
  }
  const open = handle.openPaths();
  const openGroups = new Set(open.map((p) => keyOf(relative(root, p))));
  const unloaded = [...firstOf].filter(([key]) => !openGroups.has(key)).map(([, rel]) => rel);

  const asked = query && query.text.trim() !== "" ? query : undefined;
  const scope =
    asked && provider.fileScope ? await provider.fileScope(asked.runtime, root, scan) : undefined;
  const byQuery = !handle.workspaceSymbolPerProject && handle.workspaceSymbolQueryProjects;
  const holders =
    byQuery && asked
      ? await queryHolders(asked, root, order, keyOf, open, scope, signal)
      : undefined;
  const perProject = handle.workspaceSymbolPerProject || holders !== undefined;
  // A query engine needs only the projects that hold the query (opened at the file that holds it).
  const todo = holders ?? unloaded;
  const room = Math.max(0, handle.maxDocs - open.length);
  const want = perProject ? Math.min(maxProjects, room) : 0;
  const chosen = todo.slice(0, want);
  const left = perProject ? todo.length - chosen.length : 0;
  // Any server needs one open file to answer at all. A query engine with no project to load
  // gets it too; it is no project pick, so its failure cuts nothing.
  const fallback = chosen.length === 0 && open.length === 0 && unloaded[0] !== undefined;
  if (fallback) chosen.push(unloaded[0] as string);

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
  const failed = holders !== undefined && fallback ? 0 : chosen.length - opened;
  const matches =
    asked && scope ? await openQueryFiles(handle, scan, asked, scope, keyOf, signal) : undefined;
  const all = opened + (matches?.opened ?? 0);
  const ready = all > 0 ? await handle.waitReady(signal) : { ready: true, ms: 0 };
  const projectsCapped = left > 0 || (perProject && (scan.walkCapped || failed > 0));
  return {
    projects: firstOf.size,
    loaded: firstOf.size - left - (perProject ? failed : 0),
    opened: all,
    capped: projectsCapped || Boolean(matches?.left),
    projectsCapped,
    full: left > 0 && chosen.length < maxProjects,
    ...ready,
    ...(matches ? { filesLeft: matches.left } : {}),
  };
}

/** Stands for the text of a file too large to read: it may hold the query. */
const TOO_LARGE = "";

/**
 * The text of a file that holds the query (any case, as servers match names), else undefined.
 * A file over the size limit is not read: `TOO_LARGE` when `large` is set, else undefined.
 */
async function textHolding(
  query: WarmQuery,
  abs: string,
  large = false,
): Promise<string | undefined> {
  try {
    const st = await query.runtime.stat(abs);
    if (!st) return undefined;
    if (st.size > MAX_TEXT_FILE_BYTES) return large ? TOO_LARGE : undefined;
    const text = await query.runtime.readFile(abs);
    return text.toLowerCase().includes(query.text.trim().toLowerCase()) ? text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * For `workspaceSymbolQueryProjects`: the first file (in warm-up order) that holds the query of
 * each project with no open document. A project without one cannot declare the query's name.
 * An isolated file (no config owns it) neither loads its project when opened nor shows that the
 * project is loaded when open, so it is never the pick and never counts as the project's open file.
 */
async function queryHolders(
  query: WarmQuery,
  root: string,
  order: readonly string[],
  keyOf: (rel: string) => string,
  open: readonly string[],
  scope: FileScopeTest | undefined,
  signal?: AbortSignal,
): Promise<string[]> {
  const owned = (rel: string) => scope?.(rel) !== "isolated";
  const openGroups = new Set(
    open
      .map((p) => relative(root, p))
      .filter(owned)
      .map(keyOf),
  );
  const todo = order
    .filter(owned)
    .map((rel) => ({ rel, key: keyOf(rel) }))
    .filter((c) => !openGroups.has(c.key));
  const picks = new Map<string, string>();
  for (let i = 0; i < todo.length; i += BATCH) {
    if (signal?.aborted) break;
    // Only groups without a pick can add one, so only their files are read.
    const batch = todo.slice(i, i + BATCH).filter((c) => !picks.has(c.key));
    // A file too large to read may declare the name: it counts as a holder.
    const found = await Promise.all(batch.map((c) => textHolding(query, join(root, c.rel), true)));
    batch.forEach((c, k) => {
      if (found[k] !== undefined && !picks.has(c.key)) picks.set(c.key, c.rel);
    });
  }
  // Found in warm-up order, so a repeat call is deterministic.
  return [...picks.values()];
}

/**
 * An isolated file (no project config owns it) is seen by the server only while it is open, so a
 * name search finds its declarations only when it is open. This opens the files whose text holds
 * the query (any case, as servers match names), whole-word matches first, up to the open-file
 * limit. In a root where the provider isolates every file (TS: no tsconfig.json or jsconfig.json),
 * that is every file that holds the query. In any other root, the isolated ones: the files of a
 * project are loaded by the project opens above, and a file that no config owns (`scripts/`) would
 * stay unseen. Undefined when no file is isolated: nothing changes there.
 */
async function openQueryFiles(
  handle: ServerHandle,
  scan: TreeScan,
  query: WarmQuery,
  test: FileScopeTest,
  keyOf: (rel: string) => string,
  signal?: AbortSignal,
): Promise<{ opened: number; left: number } | undefined> {
  const { provider, root } = handle;
  const needle = query.text.trim();
  const isolated = (rel: string) => test(rel) === "isolated";
  const everyIsolated = everyFileIsolated(scan.candidates, isolated);
  if (!everyIsolated && !scan.candidates.some(isolated)) return undefined;

  const word = wordRegex(needle);
  const rank = async (rel: string): Promise<number> => {
    if (!everyIsolated && !isolated(rel)) return 0;
    const text = await textHolding(query, join(root, rel));
    if (text === undefined) return 0;
    word.lastIndex = 0;
    return word.test(text) ? 2 : 1;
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
  // In a root with projects, one open file per loaded project is touched too: it keeps that
  // project loaded for this search.
  const needed = new Set(keep.map((f) => join(root, f.rel)));
  if (!everyIsolated) {
    const groups = new Set<string>();
    for (const path of open) {
      const rel = relative(root, path);
      if (!isInside(path, root) || isolated(rel) || groups.has(keyOf(rel))) continue;
      groups.add(keyOf(rel));
      needed.add(path);
    }
  }
  for (const path of needed) {
    try {
      await handle.open(path);
    } catch (e) {
      if (!(e instanceof MissingFileError)) throw e;
    }
  }
  const room = Math.max(0, handle.maxDocs - needed.size);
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
