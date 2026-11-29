import type { ServerHandle } from "../lsp/server-handle";
import type { Runtime } from "../runtime";
import { join, relative } from "./paths";

export const MAX_DEPENDENT_FILES = 12;
export const MAX_WALKED_FILES = 50_000;
export const MAX_FILE_BYTES = 1_000_000;

export interface DependentsResult {
  /** Files opened by this step. */
  opened: number;
  /** True when the 12-file cap or the walk limit cut the list. */
  capped: boolean;
  /** Time spent in the extra readiness wait, 0 when nothing was opened. */
  ms: number;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
  const word = new RegExp(`(?<![\\w$])${escapeRegExp(identifier)}(?![\\w$])`);
  const ignored = new Set(provider.ignoredDirs);
  const markers = new Set(provider.projectMarkers);

  const projectDirs = new Set<string>();
  const candidates: string[] = []; // relative paths of files with the right extension
  let walked = 0;
  let walkCapped = false;
  const queue: string[] = [""];
  while (queue.length > 0 && !walkCapped) {
    const rel = queue.pop() as string;
    let entries: Awaited<ReturnType<Runtime["readdir"]>>;
    try {
      entries = await runtime.readdir(rel === "" ? root : join(root, rel));
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isDirectory) {
        if (!ignored.has(e.name)) queue.push(rel === "" ? e.name : `${rel}/${e.name}`);
      } else if (e.isFile) {
        if (markers.has(e.name)) projectDirs.add(rel);
        if (provider.languageIdFor(e.name) !== undefined) {
          if (++walked > MAX_WALKED_FILES) {
            walkCapped = true;
            break;
          }
          candidates.push(rel === "" ? e.name : `${rel}/${e.name}`);
        }
      }
    }
  }

  const matches: string[] = [];
  for (let i = 0; i < candidates.length; i += 32) {
    if (signal?.aborted) break;
    const batch = candidates.slice(i, i + 32);
    const found = await Promise.all(
      batch.map(async (rel) => {
        const abs = join(root, rel);
        try {
          const st = await runtime.stat(abs);
          if (!st || st.size > MAX_FILE_BYTES) return undefined;
          const text = await runtime.readFile(abs);
          return text.includes(identifier) && word.test(text) ? rel : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    for (const f of found) if (f) matches.push(f);
  }
  matches.sort();

  const isProjectDir = (dir: string) => projectDirs.has(dir);
  const openGroups = new Set<string>();
  for (const p of handle.openPaths())
    openGroups.add(provider.projectKey(relative(root, p), isProjectDir));

  const picks = new Map<string, string>();
  for (const rel of matches) {
    const key = provider.projectKey(rel, isProjectDir);
    if (!openGroups.has(key) && !picks.has(key)) picks.set(key, rel);
  }
  const all = [...picks.values()];
  const chosen = all.slice(0, MAX_DEPENDENT_FILES);
  const capped = all.length > MAX_DEPENDENT_FILES || walkCapped;

  if (chosen.length === 0) return { opened: 0, capped, ms: 0 };
  for (const rel of chosen) await handle.open(join(root, rel));
  const ready = await handle.waitReady(signal);
  return { opened: chosen.length, capped, ms: ready.ms };
}
