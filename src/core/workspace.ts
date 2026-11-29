import { MAX_OPEN_DOCS, MissingFileError } from "../lsp/document-store";
import type { ServerHandle } from "../lsp/server-handle";
import type { LanguageProvider } from "../providers/types";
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
  /** True when the open-file limit left projects unloaded, so a repeat call loads no more. */
  full: boolean;
  /** False when the readiness wait after opening hit its cap. */
  ready: boolean;
  /** Time spent in that wait, 0 when nothing was opened. */
  ms: number;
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
  const ready = opened > 0 ? await handle.waitReady(signal) : { ready: true, ms: 0 };
  return {
    projects: firstOf.size,
    loaded: firstOf.size - left - (perProject ? failed : 0),
    opened,
    capped: left > 0 || (perProject && (scan.walkCapped || failed > 0)),
    full: left > 0 && chosen.length < MAX_WARM_PROJECTS,
    ...ready,
  };
}
