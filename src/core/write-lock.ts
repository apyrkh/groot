import { type Clock, systemClock } from "../lsp/readiness";
import type { Runtime } from "../runtime";
import { basename, dirname, isInside, join, resolve } from "./paths";
import { gitDirOf } from "./worktree";
import { TEMP_NAME } from "./write-files";

export type WriteCommand = "rename" | "mv";

/** How long a command waits for the one that works in the root: a large rename takes seconds. */
export const LOCK_WAIT_MS = 30_000;
const LOCK_POLL_MS = 50;
/** Older than any run: its process id then belongs to another program. */
export const LOCK_STALE_MS = 10 * 60_000;
/** A lock with no process id: its owner has this long to write it, else it was killed. */
export const LOCK_EMPTY_MS = 2000;

/** What the lock file holds, as JSON. */
interface Held {
  pid?: number;
  /** Set just before the write. */
  command?: WriteCommand;
  temps?: string[];
}

/** What a killed write left: its command, and how many of its temp files were removed now. */
export interface Leftovers {
  command: WriteCommand;
  temps: number;
}

export interface WriteLock {
  /** Set when an earlier run was killed during its write. */
  leftovers?: Leftovers;
  /** Why there is no lock file, when it could not be created: the write goes on without one. */
  missing?: string;
  /**
   * Notes the temp files of the write that starts now, for the next run if this one is killed.
   * False when the lock is no longer ours (this process slept for long): then do not write.
   */
  beforeWrite(temps: readonly string[]): Promise<boolean>;
  release(): Promise<void>;
}

export type LockResult = { lock: WriteLock } | { busy: number | undefined } | { cancelled: true };

export interface LockInput {
  runtime: Runtime;
  /** The workspace root, a real path. */
  root: string;
  command: WriteCommand;
  signal?: AbortSignal;
  clock?: Clock;
  /** Wall-clock ms, to compare with the time of the lock file. */
  now?: () => number;
}

/** `systemClock` does not keep the process alive, and nothing else does during the wait. */
const waitClock: Clock = { ...systemClock, setTimeout: (cb, ms) => setTimeout(cb, ms) };

/**
 * The lock file: in the git folder of the root, which git never shows and each linked worktree
 * has for itself; without git, a hidden file in the root.
 */
async function lockPath(runtime: Runtime, root: string): Promise<string> {
  const dotGit = join(root, ".git");
  const st = await runtime.stat(dotGit);
  if (st?.isDirectory) return join(dotGit, "groot.lock");
  const dir = st && gitDirOf(root, await runtime.readFile(dotGit).catch(() => ""));
  return dir ? join(dir, "groot.lock") : join(root, ".groot.lock");
}

function parse(text: string): Held {
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    const { pid, command, temps } = raw ?? {};
    return {
      // 0 and negative numbers name process groups, which always look alive.
      ...(Number.isSafeInteger(pid) && (pid as number) > 0 ? { pid: pid as number } : {}),
      ...(command === "rename" || command === "mv" ? { command } : {}),
      ...(Array.isArray(temps) ? { temps: temps.filter((t) => typeof t === "string") } : {}),
    };
  } catch {
    return {};
  }
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).split(",")[0] ?? "";

/**
 * Removes the temp files that a killed write named. The lock file is not trusted: only files with
 * a name that groot gives in the process `pid`, in a folder whose real path is inside the root.
 */
async function removeTemps(runtime: Runtime, root: string, { pid, temps = [] }: Held) {
  let removed = 0;
  for (const temp of temps) {
    const path = resolve(root, temp);
    if (TEMP_NAME.exec(basename(path))?.[1] !== String(pid)) continue;
    const dir = await runtime.realpath(dirname(path)).catch(() => undefined);
    if (dir === undefined || !isInside(dir, root)) continue;
    if (!(await runtime.stat(path))?.isFile) continue;
    await runtime.remove(path).then(
      () => removed++,
      () => {}, // still there: the count says what was removed
    );
  }
  return removed;
}

function isStale(runtime: Runtime, held: Held, ageMs: number): boolean {
  if (ageMs > LOCK_STALE_MS) return true;
  if (held.pid === undefined) return ageMs > LOCK_EMPTY_MS;
  // Our own id on a lock we did not make: a killed run, in a container that counts anew.
  return held.pid === runtime.pid || !runtime.isAlive(held.pid);
}

const readLock = (runtime: Runtime, path: string) => runtime.readFile(path).catch(() => undefined);

/**
 * Removes the stale lock with this text; false when another waiter is at it or was faster. One
 * waiter at a time looks again and removes, so the new lock of a faster one is never removed.
 */
async function removeStale(
  runtime: Runtime,
  path: string,
  text: string,
  now: () => number,
): Promise<boolean> {
  const guard = `${path}.stale`;
  if (!(await runtime.createFile(guard, String(runtime.pid)))) {
    const st = await runtime.stat(guard);
    if (st && now() - st.mtimeMs > LOCK_EMPTY_MS) await runtime.remove(guard);
    return false;
  }
  try {
    if ((await readLock(runtime, path)) !== text) return false;
    await runtime.remove(path);
    return true;
  } finally {
    await runtime.remove(guard);
  }
}

/** The lock that this process just created with the text `created`. */
function heldLock(
  { runtime, command }: LockInput,
  path: string,
  created: string,
): Pick<WriteLock, "beforeWrite" | "release"> {
  let own = created;
  return {
    async beforeWrite(temps) {
      if ((await readLock(runtime, path)) !== own) return false;
      const full = JSON.stringify({ ...JSON.parse(created), command, temps });
      const next = `${path}.${runtime.pid}`;
      try {
        // In one step, so a reader never sees half of it.
        await runtime.writeFile(next, full);
        await runtime.rename(next, path);
        own = full;
      } catch {
        // Only the note after a SIGKILL is lost; the lock itself still stands.
        await runtime.remove(next).catch(() => {});
      }
      return true;
    },
    async release() {
      // A lock that stays is taken over by the next run: its process is gone.
      if ((await readLock(runtime, path)) === own) await runtime.remove(path).catch(() => {});
    },
  };
}

/**
 * Takes the lock of the root, so that one `rename` or `mv` works there at a time; waits for
 * another one up to `LOCK_WAIT_MS`. A lock whose process is gone is taken over.
 */
export async function acquireWriteLock(input: LockInput): Promise<LockResult> {
  const { runtime, root, signal, clock = waitClock, now = Date.now } = input;
  const path = await lockPath(runtime, root);
  const text = JSON.stringify({ pid: runtime.pid, id: `${now()}-${Math.random()}` });
  let leftovers: Leftovers | undefined;
  const started = clock.now();
  try {
    while (!(await runtime.createFile(path, text))) {
      if (signal?.aborted) return { cancelled: true };
      const other = await readLock(runtime, path);
      const st = await runtime.stat(path);
      const held = parse(other ?? "");
      if (
        other !== undefined &&
        st &&
        isStale(runtime, held, now() - st.mtimeMs) &&
        (await removeStale(runtime, path, other, now))
      ) {
        if (held.temps && held.command)
          leftovers = {
            command: held.command,
            temps: await removeTemps(runtime, root, held),
          };
        continue;
      }
      if (clock.now() - started >= LOCK_WAIT_MS) return { busy: held.pid };
      await new Promise<void>((r) => clock.setTimeout(r, LOCK_POLL_MS));
    }
  } catch (e) {
    const missing = reasonOf(e);
    return {
      lock: {
        ...(leftovers ? { leftovers } : {}),
        missing,
        beforeWrite: async () => true,
        release: async () => {},
      },
    };
  }
  return { lock: { ...(leftovers ? { leftovers } : {}), ...heldLock(input, path, text) } };
}
