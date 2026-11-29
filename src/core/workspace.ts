import type { ServerHandle } from "../lsp/server-handle";
import type { TreeScan } from "./dependents";
import { join, relative } from "./paths";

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
  /** False when the readiness wait after opening hit its cap. */
  ready: boolean;
  /** Time spent in that wait, 0 when nothing was opened. */
  ms: number;
}

const depth = (rel: string) => rel.split("/").length;
/** Shallow files first (the main project of a repo tends to sit near the root), then by path. */
const byRank = (a: string, b: string) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0);

/** The file a server is started with when the call has no file: shallowest source file, then path order. */
export function anchorFile(scan: TreeScan): string | undefined {
  return [...scan.candidates].sort(byRank)[0];
}

/**
 * Makes a workspace-wide query find symbols of every package. A server that searches only
 * loaded projects (`workspaceSymbolPerProject`) gets one file per project that has no open
 * document yet, up to the cap; any other server gets one file, as it needs at least one.
 * Picks are the shallowest file of each project, projects with shallow files first, so a repeat call is deterministic.
 */
export async function warmProjects(
  handle: ServerHandle,
  scan: TreeScan,
  signal?: AbortSignal,
): Promise<WarmResult> {
  const { provider, root } = handle;
  const isProjectDir = (dir: string) => scan.projectDirs.has(dir);
  const keyOf = (rel: string) => provider.projectKey(rel, isProjectDir);

  const firstOf = new Map<string, string>();
  for (const rel of [...scan.candidates].sort(byRank)) {
    const key = keyOf(rel);
    if (!firstOf.has(key)) firstOf.set(key, rel);
  }
  const open = handle.openPaths();
  const openGroups = new Set(open.map((p) => keyOf(relative(root, p))));
  const todo = [...firstOf].filter(([key]) => !openGroups.has(key)).map(([, rel]) => rel);

  const perProject = handle.workspaceSymbolPerProject;
  const want = perProject ? MAX_WARM_PROJECTS : open.length === 0 ? 1 : 0;
  const chosen = todo.slice(0, want);
  const left = perProject ? todo.length - chosen.length : 0;
  const base = {
    projects: firstOf.size,
    capped: left > 0 || (perProject && scan.walkCapped),
  };

  for (const rel of chosen) await handle.open(join(root, rel));
  const ready = chosen.length > 0 ? await handle.waitReady(signal) : { ready: true, ms: 0 };
  return { ...base, loaded: base.projects - left, opened: chosen.length, ...ready };
}
