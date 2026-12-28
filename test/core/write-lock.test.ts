import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireWriteLock,
  LOCK_EMPTY_MS,
  LOCK_STALE_MS,
  LOCK_WAIT_MS,
  type LockInput,
  type WriteLock,
} from "../../src/core/write-lock";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { FakeClock } from "../lsp/fake-clock";

const LIVE = 11;
const DEAD = 22;
const runtime: Runtime = { ...detectRuntime(), pid: 33, isAlive: (pid) => pid !== DEAD };

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function repo(git = true) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "groot-lock-")));
  dirs.push(root);
  if (git) mkdirSync(join(root, ".git"));
  const path = git ? join(root, ".git/groot.lock") : join(root, ".groot.lock");
  return { root, path };
}

const take = async (root: string, more: Partial<LockInput> = {}): Promise<WriteLock> => {
  const got = await acquireWriteLock({ runtime, root, command: "rename", ...more });
  if (!("lock" in got)) throw new Error(`no lock: ${JSON.stringify(got)}`);
  return got.lock;
};

/** Moves the clock until `done` settles. */
async function run<T>(clock: FakeClock, done: Promise<T>): Promise<T> {
  let settled = false;
  void done.finally(() => {
    settled = true;
  });
  while (!settled) {
    await clock.advance(50);
    await new Promise((r) => setTimeout(r, 0));
  }
  return done;
}

const age = (path: string, ms: number) => {
  const t = (Date.now() - ms) / 1000;
  utimesSync(path, t, t);
};

describe("the lock file", () => {
  test("is in the git folder, or hidden in the root without git; gone after release", async () => {
    for (const git of [true, false]) {
      const { root, path } = repo(git);
      const lock = await take(root);
      expect(JSON.parse(readFileSync(path, "utf8")).pid).toBe(33);
      await lock.release();
      expect(existsSync(path)).toBe(false);
      expect(readdirSync(root)).toEqual(git ? [".git"] : []);
    }
  });

  test("a linked worktree has its own, in the folder its .git file names", async () => {
    const { root, path } = repo();
    const wt = join(root, "wt");
    mkdirSync(wt);
    mkdirSync(join(root, ".git/worktrees/wt"), { recursive: true });
    writeFileSync(join(wt, ".git"), "gitdir: ../.git/worktrees/wt\n");
    await take(wt);
    expect(existsSync(join(root, ".git/worktrees/wt/groot.lock"))).toBe(true);
    // The main checkout is free.
    await take(root);
    expect(existsSync(path)).toBe(true);
  });

  test("cannot be created: the reason, and the write goes on", async () => {
    const { root } = repo();
    const denied: Runtime = {
      ...runtime,
      createFile: async () => {
        throw Object.assign(new Error("EROFS: read-only file system, open '/x'"), {
          code: "EROFS",
        });
      },
    };
    const lock = await take(root, { runtime: denied });
    expect(lock.missing).toBe("EROFS: read-only file system");
    expect(await lock.beforeWrite(["a"])).toBe(true);
    await lock.release();
  });
});

describe("another lock", () => {
  test("a live one: waits until it is released", async () => {
    const { root, path } = repo();
    const clock = new FakeClock();
    writeFileSync(path, JSON.stringify({ pid: LIVE, id: "x" }));
    const waiting = take(root, { clock });
    await clock.advance(1000);
    expect(JSON.parse(readFileSync(path, "utf8")).pid).toBe(LIVE);
    rmSync(path);
    await run(clock, waiting);
    expect(JSON.parse(readFileSync(path, "utf8")).pid).toBe(33);
  });

  test("a live one that does not end: busy after the wait, its lock untouched", async () => {
    const { root, path } = repo();
    const clock = new FakeClock();
    const text = JSON.stringify({ pid: LIVE, id: "x" });
    writeFileSync(path, text);
    const got = await run(clock, acquireWriteLock({ runtime, root, command: "mv", clock }));
    expect(got).toEqual({ busy: LIVE });
    expect(clock.now()).toBeGreaterThanOrEqual(LOCK_WAIT_MS);
    expect(readFileSync(path, "utf8")).toBe(text);
  });

  test("an abort ends the wait", async () => {
    const { root, path } = repo();
    const clock = new FakeClock();
    writeFileSync(path, JSON.stringify({ pid: LIVE }));
    const ac = new AbortController();
    const waiting = acquireWriteLock({
      runtime,
      root,
      command: "mv",
      clock,
      signal: ac.signal,
    });
    await clock.advance(1000);
    ac.abort();
    expect(await run(clock, waiting)).toEqual({ cancelled: true });
    expect(clock.now()).toBeLessThan(LOCK_WAIT_MS);
  });

  test("taken over at once: a dead process, our own id, a reused id on an old lock", async () => {
    for (const [pid, ms] of [
      [DEAD, 0],
      [33, 0],
      [LIVE, LOCK_STALE_MS + 1000],
    ] as const) {
      const { root, path } = repo();
      writeFileSync(path, JSON.stringify({ pid, id: "x" }));
      age(path, ms);
      const lock = await take(root, { clock: new FakeClock() });
      expect(lock.leftovers).toBeUndefined();
      expect(readdirSync(join(root, ".git"))).toEqual(["groot.lock"]);
      await lock.release();
      expect(existsSync(path)).toBe(false);
    }
  });

  test("an empty lock (its owner has yet to write, or was killed) is stale after a short time", async () => {
    const { root, path } = repo();
    writeFileSync(path, "");
    const now = Date.now();
    const clock = new FakeClock();
    let taken = false;
    const waiting = take(root, { clock, now: () => now + clock.now() }).then((lock) => {
      taken = true;
      return lock;
    });
    await clock.advance(LOCK_EMPTY_MS / 2);
    expect(taken).toBe(false);
    await run(clock, waiting);
    expect(clock.now()).toBeLessThan(LOCK_WAIT_MS);
  });

  test("a lock with an id that no process has is like an empty one", async () => {
    for (const pid of [0, -1, 1.5]) {
      const { root, path } = repo();
      writeFileSync(path, JSON.stringify({ pid }));
      age(path, LOCK_EMPTY_MS + 1000);
      await take(root, { clock: new FakeClock() });
      expect(JSON.parse(readFileSync(path, "utf8")).pid).toBe(33);
    }
  });

  test("20 waiters on one dead lock: one at a time holds it", async () => {
    const { root, path } = repo();
    writeFileSync(path, JSON.stringify({ pid: DEAD, id: "x" }));
    let holders = 0;
    let most = 0;
    await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const lock = await take(root, { runtime: { ...runtime, pid: 100 + i } });
        most = Math.max(most, ++holders);
        // Only a holder whose lock still stands may write.
        expect(await lock.beforeWrite([])).toBe(true);
        await new Promise((r) => setTimeout(r, 2));
        holders--;
        await lock.release();
      }),
    );
    expect(most).toBe(1);
    expect(readdirSync(join(root, ".git"))).toEqual([]);
  });

  test("a lock that another run took over: no write, and it stays", async () => {
    const { root, path } = repo();
    const slept = await take(root);
    writeFileSync(path, JSON.stringify({ pid: LIVE, id: "other" }));
    expect(await slept.beforeWrite(["a"])).toBe(false);
    await slept.release();
    expect(JSON.parse(readFileSync(path, "utf8")).pid).toBe(LIVE);
  });
});

describe("leftovers of a killed write", () => {
  test("only temp files of groot inside the root are removed, and counted", async () => {
    const { root, path } = repo();
    const outside = repo().root;
    const temp = (dir: string, name = ".groot-rename-22-1-a.ts.tmp") => {
      writeFileSync(join(dir, name), "x");
      return join(dir, name);
    };
    const own = temp(root);
    symlinkSync(outside, join(root, "link"));
    const kept = [
      temp(outside, ".groot-rename-22-3-a.ts.tmp"),
      temp(join(root, "link")),
      temp(root, "a.ts"),
      temp(root, ".groot-rename-notes.md"),
      // Of another process: not from the write that the lock tells of.
      temp(root, ".groot-rename-44-1-a.ts.tmp"),
    ];
    const killed = await take(root, { runtime: { ...runtime, pid: DEAD }, command: "mv" });
    expect(
      await killed.beforeWrite([own, join(root, "gone/.groot-rename-22-2-b.ts.tmp"), ...kept]),
    ).toBe(true);
    const next = await take(root);
    expect(next.leftovers).toEqual({ command: "mv", temps: 1 });
    expect(existsSync(own)).toBe(false);
    for (const f of kept) expect(existsSync(f)).toBe(true);
    await next.release();
    expect(existsSync(path)).toBe(false);
    expect((await take(root)).leftovers).toBeUndefined();
  });

  test.skipIf(process.getuid?.() === 0)("a stale lock in a read-only folder: no lock", async () => {
    const { root, path } = repo();
    writeFileSync(path, JSON.stringify({ pid: DEAD }));
    chmodSync(join(root, ".git"), 0o555);
    try {
      expect((await take(root)).missing).toStartWith("EACCES: permission denied");
    } finally {
      chmodSync(join(root, ".git"), 0o755);
    }
  });
});
