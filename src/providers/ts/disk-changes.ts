import type { DiagnosticsPullInput, EngineContext } from "../types";

/** On the first scan there is no earlier one: files changed this recently are sent. */
export const FIRST_SCAN_RECENT_MS = 2000;
/** Above this many files the scan stops, and diagnostics settle with a fixed wait instead. */
export const MAX_SCAN_FILES = 5000;
const BATCH = 64;
/** Files that can be in a TS program or change it (sources, declarations, tsconfig, package.json). */
const WATCHED = /\.(?:[cm]?[jt]sx?|json)$/;
/** The provider's ignored dirs. Dot dirs are skipped too, as TypeScript's `**` wildcard skips them. */
const SKIPPED = new Set(["node_modules", "dist", "build", "coverage"]);

const CREATED = 1;
const CHANGED = 2;
const DELETED = 3;

/**
 * For a server that learns of disk edits only from its own file watcher (tsgo: about 150 ms
 * late, more under load). Before each diagnostics pull this scans the root, compares it with
 * the last scan and sends the difference as `workspace/didChangeWatchedFiles`, so the pull
 * already answers for those edits. Open documents are skipped: groot syncs them itself.
 *
 * The returned check gives true ("may lag": settle with a wait) only when the scan hit the
 * file cap. Calls that overlap share one scan.
 */
export function diskChangeNotifier(
  ctx: EngineContext,
): (input: DiagnosticsPullInput) => Promise<boolean> {
  let known: Map<string, string> | undefined;
  let running: Promise<boolean> | undefined;

  async function listFiles(): Promise<string[] | undefined> {
    const { runtime } = ctx;
    const files: string[] = [];
    let level = [ctx.root];
    while (level.length > 0) {
      const next: string[] = [];
      for (let i = 0; i < level.length; i += BATCH) {
        const lists = await Promise.all(
          level.slice(i, i + BATCH).map((dir) =>
            runtime.readdir(dir).then(
              (entries) => ({ dir, entries }),
              () => ({ dir, entries: [] }),
            ),
          ),
        );
        for (const { dir, entries } of lists) {
          for (const e of entries) {
            if (e.isDirectory) {
              if (!SKIPPED.has(e.name) && !e.name.startsWith(".")) next.push(`${dir}/${e.name}`);
            } else if (e.isFile && WATCHED.test(e.name)) {
              if (files.push(`${dir}/${e.name}`) > MAX_SCAN_FILES) return undefined;
            }
          }
        }
      }
      level = next;
    }
    return files;
  }

  async function scan(input: DiagnosticsPullInput): Promise<boolean> {
    const { runtime } = ctx;
    const files = await listFiles();
    if (!files) {
      known = undefined;
      return true;
    }
    const stats = await Promise.all(files.map((p) => runtime.stat(p).catch(() => null)));
    const since = Date.now() - FIRST_SCAN_RECENT_MS;
    const now = new Map<string, string>();
    const changes: { uri: string; type: number }[] = [];
    const add = (path: string, type: number) => {
      if (!input.isOpen(path)) changes.push({ uri: runtime.toFileUri(path), type });
    };
    files.forEach((path, k) => {
      const st = stats[k];
      if (!st) return;
      const sig = `${st.mtimeMs}:${st.size}`;
      now.set(path, sig);
      if (known) {
        const old = known.get(path);
        if (old === undefined) add(path, CREATED);
        else if (old !== sig) add(path, CHANGED);
      } else if (st.mtimeMs >= since) {
        add(path, CHANGED);
      }
    });
    if (known) for (const path of known.keys()) if (!now.has(path)) add(path, DELETED);
    known = now;
    if (changes.length > 0) input.notify("workspace/didChangeWatchedFiles", { changes });
    return false;
  }

  return (input) => {
    running ??= scan(input).finally(() => {
      running = undefined;
    });
    return running;
  };
}
