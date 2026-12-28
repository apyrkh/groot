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
  /** Write the new content here instead, and remove `path` (a file rename). Must not exist. */
  moveTo?: string;
}

export type WriteResult = { ok: true } | { ok: false; error: string };

const BOM = "﻿";
const full = (text: string, bom: boolean) => (bom ? BOM + text : text);

/** The names `writeAll` gives its temp files, next to the files they replace, with the process id. */
export const TEMP_NAME = /^\.groot-rename-(\d+)-\d+-.+\.tmp$/;

const utf8 = new TextEncoder();
let counter = 0;

/**
 * All-or-nothing replace of several files.
 * 1. Guard: every file must still equal its snapshot (mtime, size, content), and a `moveTo`
 *    target must not exist; else nothing is written.
 * 2. Every new content goes to a temp file in the target's directory, with the old mode.
 * 3. Each temp is renamed over its file (or onto its new path), after one more stat check.
 * 4. The old paths of moved files are removed, last.
 * Between 1 and 2 `beforeWrite` gets the paths of the temp files; false from it stops the write.
 * A failure in 2-4 removes the temps, restores the files already replaced, removes new paths
 * and restores removed old paths.
 */
export async function writeAll(
  runtime: Runtime,
  files: readonly FileWrite[],
  beforeWrite?: (temps: readonly string[]) => Promise<boolean>,
): Promise<WriteResult> {
  /** The mode and the change time of each file at the check. */
  const checked = new Map<string, { mode: number; ctimeMs: number }>();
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
    if (f.moveTo !== undefined && (await runtime.stat(f.moveTo))) {
      return refused(f.moveTo, "exists (a file would be moved there)");
    }
    checked.set(f.path, st);
  }

  const temps = new Map<string, string>();
  const tempFor = (path: string) =>
    join(dirname(path), `.groot-rename-${runtime.pid}-${++counter}-${basename(path)}.tmp`);
  // An OS error names the temp file; the answer names the file it was meant for.
  const targetOf = new Map<string, string>();
  const named = (text: string) => {
    let out = text;
    for (const [tmp, target] of targetOf) out = out.replaceAll(tmp, target);
    return out;
  };
  const cleanTemps = async () => {
    for (const t of temps.values()) await runtime.remove(t).catch(() => {});
  };
  for (const f of files) {
    const tmp = tempFor(f.moveTo ?? f.path);
    temps.set(f.path, tmp);
    targetOf.set(tmp, f.moveTo ?? f.path);
  }
  if (beforeWrite && !(await beforeWrite([...temps.values()])))
    return {
      ok: false,
      error:
        "rename aborted, nothing written: it took so long that another groot rename or mv may have started here (run the command again)",
    };
  try {
    for (const f of files) {
      const tmp = temps.get(f.path) as string;
      await runtime.writeFile(tmp, full(f.newText, f.bom), checked.get(f.path)?.mode);
    }
  } catch (e) {
    await cleanTemps();
    return { ok: false, error: `rename failed, nothing written: ${named(msg(e))}` };
  }

  const done: FileWrite[] = [];
  const doneStat = new Map<string, { mtimeMs: number; size: number }>();
  try {
    for (const f of files) {
      const st = await runtime.stat(f.path);
      // The change time also shows an edit that kept the size and the old mtime.
      if (!st?.isFile || st.ctimeMs !== checked.get(f.path)?.ctimeMs || st.size !== f.size) {
        throw new ChangedError(f.path);
      }
      const target = f.moveTo ?? f.path;
      if (f.moveTo !== undefined && (await runtime.stat(f.moveTo)))
        throw new ChangedError(f.moveTo);
      await runtime.rename(temps.get(f.path) as string, target);
      temps.delete(f.path);
      done.push(f);
      const after = await runtime.stat(target);
      if (after) doneStat.set(f.path, { mtimeMs: after.mtimeMs, size: after.size });
    }
    for (const f of files) if (f.moveTo !== undefined) await runtime.remove(f.path);
    return { ok: true };
  } catch (e) {
    await cleanTemps();
    const stuck: string[] = [];
    for (const f of done.reverse()) {
      if (!(await restore(runtime, f, checked.get(f.path)?.mode, doneStat.get(f.path), tempFor))) {
        stuck.push(f.path);
      }
    }
    const why = e instanceof ChangedError ? `${e.path} changed on disk` : named(msg(e));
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
    const now = await runtime.stat(f.moveTo ?? f.path);
    if (wrote && (!now || now.mtimeMs !== wrote.mtimeMs || now.size !== wrote.size)) return false;
    if (f.moveTo !== undefined) {
      // The old path may be gone already (step 4): bring it back, then drop the new path.
      if (!(await runtime.stat(f.path))) {
        await runtime.writeFile(tmp, full(f.oldText, f.bom), mode);
        await runtime.rename(tmp, f.path);
      }
      await runtime.remove(f.moveTo);
      return true;
    }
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
    error: `rename aborted, nothing written: ${path} ${what} after the edit was computed (run the command again)`,
  };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
