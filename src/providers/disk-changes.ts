import { type BesideRule, ignoredBeside } from "../core/ignored";
import type { DiagnosticsPullInput, EngineContext } from "./types";

/** On the first scan there is no earlier one: files changed this recently are sent. */
export const FIRST_SCAN_RECENT_MS = 2000;
const BATCH = 64;

/** What the scan needs from the caller: send a notification, and skip open documents. */
export type DiskChangeInput = Pick<DiagnosticsPullInput, "notify" | "isOpen">;

export interface DiskChangeOptions {
  /** True for a file name the server cares about. */
  watched(name: string): boolean;
  /** Directory names not entered. Dot dirs are always skipped. */
  skipped: ReadonlySet<string>;
  /** Directory names also skipped when a build file sits beside them. */
  skippedBeside?: BesideRule;
  /** Above this many watched files the scan stops and sends nothing. */
  maxFiles: number;
  /**
   * Skip the scan when the last one ended less than this long ago (a scan of a very large
   * tree costs about 100 ms). Changes then reach the server with the next scan.
   */
  minIntervalMs?: number;
  /** Clock for `minIntervalMs`; default `Date.now`. */
  now?: () => number;
}

const CREATED = 1;
const CHANGED = 2;
const DELETED = 3;

/**
 * For a server that learns of disk edits late (tsgo's own watcher: about 150 ms) or not at all
 * (a server that relies on the client's watcher). This scans the root, compares it with the
 * last scan and sends the difference as `workspace/didChangeWatchedFiles`. Open documents are
 * skipped: groot syncs them itself.
 *
 * The returned check gives true ("may lag") only when the scan hit the file cap; the cap is
 * logged once. Calls that overlap share one scan.
 */
export function diskChangeNotifier(
  ctx: EngineContext,
  opts: DiskChangeOptions,
): (input: DiskChangeInput) => Promise<boolean> {
  let known: Map<string, string> | undefined;
  let running: Promise<boolean> | undefined;
  let capLogged = false;
  let last: { at: number; lag: boolean } | undefined;
  const now = opts.now ?? Date.now;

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
          const names = opts.skippedBeside ? entries.map((x) => x.name) : [];
          for (const e of entries) {
            if (e.isDirectory) {
              if (
                !opts.skipped.has(e.name) &&
                !e.name.startsWith(".") &&
                !ignoredBeside(opts.skippedBeside, e.name, names)
              ) {
                next.push(`${dir}/${e.name}`);
              }
            } else if (e.isFile && opts.watched(e.name)) {
              if (files.push(`${dir}/${e.name}`) > opts.maxFiles) return undefined;
            }
          }
        }
      }
      level = next;
    }
    return files;
  }

  async function scan(input: DiskChangeInput): Promise<boolean> {
    const { runtime } = ctx;
    const files = await listFiles();
    if (!files) {
      known = undefined;
      if (!capLogged) ctx.logger.info(`disk scan: more than ${opts.maxFiles} files, no events`);
      capLogged = true;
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
    const min = opts.minIntervalMs;
    if (!running && last && min !== undefined && now() - last.at < min) {
      return Promise.resolve(last.lag);
    }
    running ??= scan(input)
      .then((lag) => {
        last = { at: now(), lag };
        return lag;
      })
      .finally(() => {
        running = undefined;
      });
    return running;
  };
}
