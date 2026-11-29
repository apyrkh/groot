import type { Runtime } from "../runtime";
import { basename, dirname, join } from "./paths";

/** One file to replace: what we read and computed on, and what to write. */
export interface FileWrite {
  path: string;
  /** Content the edit was computed on (no BOM). */
  oldText: string;
  newText: string;
  bom: boolean;
  /** Stat of the snapshot. */
  mtimeMs: number;
  size: number;
}

export type WriteResult = { ok: true } | { ok: false; error: string };

const BOM = "﻿";
const full = (text: string, bom: boolean) => (bom ? BOM + text : text);

const utf8 = new TextEncoder();
let counter = 0;

/**
 * All-or-nothing replace of several files.
 * 1. Guard: every file must still equal its snapshot (mtime, size, content); else nothing is written.
 * 2. Every new content goes to a temp file in the file's directory, with the old mode.
 * 3. Each temp is renamed over its file, after one more stat check of that file.
 * A failure in 2 or 3 removes the temps and restores the files already replaced.
 */
export async function writeAll(
  runtime: Runtime,
  files: readonly FileWrite[],
): Promise<WriteResult> {
  const modes = new Map<string, number>();
  for (const f of files) {
    const st = await runtime.stat(f.path);
    if (!st?.isFile) return changed(f.path, "was deleted");
    if (st.mtimeMs !== f.mtimeMs || st.size !== f.size) return changed(f.path);
    let disk: string;
    try {
      disk = await runtime.readFile(f.path);
    } catch {
      return changed(f.path, "was deleted");
    }
    if (disk !== full(f.oldText, f.bom)) return changed(f.path);
    // Invalid UTF-8 decodes to U+FFFD; writing the text back would change other bytes.
    if (utf8.encode(disk).length !== st.size) return refused(f.path, "is not valid UTF-8 text");
    // Replacing the file would silently drop write protection or split the hard links.
    if ((st.mode & 0o200) === 0) return refused(f.path, "is read-only");
    if (st.nlink > 1) return refused(f.path, "has hard links (a replace would split them)");
    modes.set(f.path, st.mode);
  }

  const temps = new Map<string, string>();
  const tempFor = (path: string) =>
    join(dirname(path), `.groot-rename-${runtime.pid}-${++counter}-${basename(path)}.tmp`);
  const cleanTemps = async () => {
    for (const t of temps.values()) await runtime.remove(t).catch(() => {});
  };
  try {
    for (const f of files) {
      const tmp = tempFor(f.path);
      temps.set(f.path, tmp);
      await runtime.writeFile(tmp, full(f.newText, f.bom), modes.get(f.path));
    }
  } catch (e) {
    await cleanTemps();
    return { ok: false, error: `rename failed, nothing written: ${msg(e)}` };
  }

  const done: FileWrite[] = [];
  const doneStat = new Map<string, { mtimeMs: number; size: number }>();
  try {
    for (const f of files) {
      const st = await runtime.stat(f.path);
      if (!st?.isFile || st.mtimeMs !== f.mtimeMs || st.size !== f.size) {
        throw new ChangedError(f.path);
      }
      await runtime.rename(temps.get(f.path) as string, f.path);
      temps.delete(f.path);
      done.push(f);
      const after = await runtime.stat(f.path);
      if (after) doneStat.set(f.path, { mtimeMs: after.mtimeMs, size: after.size });
    }
    return { ok: true };
  } catch (e) {
    await cleanTemps();
    const stuck: string[] = [];
    for (const f of done.reverse()) {
      if (!(await restore(runtime, f, modes.get(f.path), doneStat.get(f.path), tempFor))) {
        stuck.push(f.path);
      }
    }
    const why = e instanceof ChangedError ? `${e.path} changed on disk` : msg(e);
    const tail =
      stuck.length > 0
        ? `; could not restore: ${stuck.join(", ")}`
        : done.length > 0
          ? "; restored the files already written"
          : "; nothing written";
    return { ok: false, error: `rename failed: ${why}${tail}` };
  }
}

class ChangedError extends Error {
  constructor(readonly path: string) {
    super(`${path} changed on disk`);
  }
}

async function restore(
  runtime: Runtime,
  f: FileWrite,
  mode: number | undefined,
  wrote: { mtimeMs: number; size: number } | undefined,
  tempFor: (p: string) => string,
): Promise<boolean> {
  const tmp = tempFor(f.path);
  try {
    // Someone edited the file after our write: their change wins, report it.
    const now = await runtime.stat(f.path);
    if (wrote && (!now || now.mtimeMs !== wrote.mtimeMs || now.size !== wrote.size)) return false;
    await runtime.writeFile(tmp, full(f.oldText, f.bom), mode);
    await runtime.rename(tmp, f.path);
    return true;
  } catch {
    await runtime.remove(tmp).catch(() => {});
    return false;
  }
}

function refused(path: string, why: string): WriteResult {
  return { ok: false, error: `rename refused, nothing written: ${path} ${why}` };
}

function changed(path: string, what = "changed on disk"): WriteResult {
  return {
    ok: false,
    error: `rename aborted, nothing written: ${path} ${what} after the edit was computed (retry)`,
  };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
