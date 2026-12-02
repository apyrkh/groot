import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Lease, ProviderRegistry } from "../../src/core/registry";
import type { Runtime } from "../../src/runtime";
import { makeEnv, pidAlive, sleep, type TestEnv, waitFor } from "../fake-lsp/helpers";
import type { FakeOptions } from "../fake-lsp/provider";
import { FakeClock } from "../lsp/fake-clock";

const GB = 1024 * 1024 * 1024;
const MIN = 60_000;

let env: TestEnv;
let reg: ProviderRegistry | undefined;
const dirs: string[] = [];

afterEach(async () => {
  await reg?.dispose();
  reg = undefined;
  env.cleanup();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A git repo with one `.fake` file: its own server key. Returns the file. */
function repo(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "groot-budget-")));
  dirs.push(d);
  mkdirSync(join(d, ".git"));
  writeFileSync(join(d, "x.fake"), "x\n");
  return join(d, "x.fake");
}

interface Opts {
  maxServers?: number;
  memoryBudgetBytes?: number;
  /** Replaces `processTreeRss`. */
  rss?: (pids: readonly number[]) => Promise<Map<number, number>>;
  fake?: FakeOptions;
  idleMs?: number;
}

function setup(opts: Opts = {}) {
  env = makeEnv({}, opts.fake);
  const clock = new FakeClock();
  let spawns = 0;
  let rssCalls = 0;
  const runtime: Runtime = {
    ...env.runtime,
    spawn: (...a) => {
      spawns++;
      return env.runtime.spawn(...a);
    },
    processTreeRss: (pids) => {
      rssCalls++;
      return opts.rss ? opts.rss(pids) : env.runtime.processTreeRss(pids);
    },
  };
  reg = new ProviderRegistry({
    runtime,
    logger: env.logger,
    providers: [env.provider],
    clock,
    ...(opts.maxServers !== undefined ? { maxServers: opts.maxServers } : {}),
    ...(opts.memoryBudgetBytes !== undefined ? { memoryBudgetBytes: opts.memoryBudgetBytes } : {}),
    ...(opts.idleMs !== undefined ? { idleMs: opts.idleMs } : {}),
  });
  const r = reg;
  const files = [repo(), repo(), repo()] as const;
  /** Takes and releases a server; returns its pid. */
  const use = async (file: string) => {
    const lease = await r.acquire(env.root, file);
    lease.release();
    return lease.handle.pid as number;
  };
  return { reg: r, clock, files, use, spawns: () => spawns, rssCalls: () => rssCalls };
}

/** Lets the background budget check (no ps) run to its end. */
const settle = () => sleep(100);

describe("server budget", () => {
  test("server cap: the least recently used idle server is stopped", async () => {
    const s = setup({ maxServers: 2 });
    const [a, b, c] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(2 * MIN);
    const pb = await s.use(b);
    await s.clock.advance(3 * MIN);
    const lease = await s.reg.acquire(env.root, c);
    await waitFor(() => !pidAlive(pa), 3000, "eviction of a");
    expect(pidAlive(pb)).toBe(true);
    expect(s.reg.size).toBe(2);
    expect(await lease.handle.request("fake/state")).toBeDefined();
    lease.release();
    expect(env.logs.join("")).toContain("server cap 2, shutting down");
  });

  test("memory budget: stop the oldest until the rest fits", async () => {
    const bytes = new Map<number, number>();
    const s = setup({
      memoryBudgetBytes: 2 * GB,
      rss: async (pids) => new Map(pids.map((p) => [p, bytes.get(p) ?? 0])),
    });
    const [a, b, c] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(3 * MIN);
    const pb = await s.use(b);
    await s.clock.advance(3 * MIN);
    bytes.set(pa, 1.5 * GB);
    bytes.set(pb, 1.0 * GB);
    const pc = await s.use(c);
    await waitFor(() => !pidAlive(pa), 3000, "eviction of a");
    await settle();
    expect(pidAlive(pb)).toBe(true);
    expect(pidAlive(pc)).toBe(true);
    expect(s.reg.size).toBe(2);
  });

  test("a recently used server is kept", async () => {
    const s = setup({ maxServers: 1 });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(30_000);
    const pb = await s.use(b);
    await settle();
    expect(pidAlive(pa)).toBe(true);
    expect(pidAlive(pb)).toBe(true);
    expect(s.reg.size).toBe(2);
    expect(env.logs.join("")).toContain("server cap 1 exceeded: 2 servers");
  });

  test("a busy server is kept", async () => {
    const s = setup({ maxServers: 1 });
    const [a, b] = s.files;
    const held = await s.reg.acquire(env.root, a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await settle();
    expect(pidAlive(held.handle.pid)).toBe(true);
    expect(s.reg.size).toBe(2);
    held.release();
  });

  test("an importing server is kept", async () => {
    const s = setup({ maxServers: 1, fake: { readySignal: "fake/ready" } });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await settle();
    expect(pidAlive(pa)).toBe(true);
    expect(s.reg.size).toBe(2);
  });

  test("limits off: nothing is stopped and ps is not run", async () => {
    const s = setup({ maxServers: 0, memoryBudgetBytes: 0 });
    const [a, b, c] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await s.use(c);
    await settle();
    expect(pidAlive(pa)).toBe(true);
    expect(s.reg.size).toBe(3);
    expect(s.rssCalls()).toBe(0);
  });

  test("RSS not available: the memory budget is skipped", async () => {
    const s = setup({ maxServers: 5, memoryBudgetBytes: 1, rss: async () => new Map() });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await waitFor(() => s.rssCalls() === 1, 3000, "ps call");
    await settle();
    expect(pidAlive(pa)).toBe(true);
    expect(s.reg.size).toBe(2);
  });

  test("a call that takes a server during the ps wait keeps it", async () => {
    let answer: ((m: Map<number, number>) => void) | undefined;
    const s = setup({
      memoryBudgetBytes: 1 * GB,
      rss: () => new Promise((r) => (answer = r)),
    });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await waitFor(() => answer !== undefined, 3000, "ps call");
    // A call takes the candidate while ps runs.
    const lease: Lease = await s.reg.acquire(env.root, a);
    answer?.(new Map([[pa, 3 * GB]]));
    await settle();
    expect(pidAlive(pa)).toBe(true);
    expect(lease.handle.pid).toBe(pa);
    expect(await lease.handle.request("fake/state")).toBeDefined();
    lease.release();
    expect(s.reg.size).toBe(2);
    expect(env.logs.join("")).toContain("memory budget exceeded");
  });

  test("a call that used a server during the ps wait keeps it", async () => {
    let answer: ((m: Map<number, number>) => void) | undefined;
    const s = setup({
      memoryBudgetBytes: 1 * GB,
      rss: () => new Promise((r) => (answer = r)),
    });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await waitFor(() => answer !== undefined, 3000, "ps call");
    await s.use(a); // taken and released: now recently used
    answer?.(new Map([[pa, 3 * GB]]));
    await settle();
    expect(pidAlive(pa)).toBe(true);
  });

  test("dispose during the ps wait: nothing is stopped or recorded after it", async () => {
    let answer: ((m: Map<number, number>) => void) | undefined;
    const s = setup({
      memoryBudgetBytes: 1 * GB,
      rss: () => new Promise((r) => (answer = r)),
    });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await waitFor(() => answer !== undefined, 3000, "ps call");
    await s.reg.dispose();
    answer?.(new Map([[pa, 3 * GB]]));
    await settle();
    expect(s.reg.stopped()).toEqual([]);
    expect(env.logs.join("")).not.toContain("server budget check failed");
  });

  test("a failed check is a warning, and the next check still runs", async () => {
    let calls = 0;
    const s = setup({
      memoryBudgetBytes: 1 * GB,
      rss: async (pids) => {
        calls++;
        if (calls === 1) throw new Error("ps broke");
        return new Map(pids.map((p) => [p, 3 * GB]));
      },
    });
    const [a, b, c] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await waitFor(() => env.logs.join("").includes("server budget check failed"), 3000, "warn");
    expect(pidAlive(pa)).toBe(true);
    await s.clock.advance(5 * MIN);
    await s.use(c);
    await waitFor(() => !pidAlive(pa), 3000, "eviction of a");
    expect(s.reg.stopped().map((r) => r.reason.kind)).toContain("memory");
  });

  test("a start that fails stops no other server", async () => {
    const s = setup({ maxServers: 1 });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    env.provider.engines = async () => [
      {
        id: "bad",
        prepare: async () => {
          throw new Error("no binary");
        },
      },
    ];
    await expect(s.reg.acquire(env.root, b)).rejects.toThrow("no binary");
    await settle();
    expect(pidAlive(pa)).toBe(true);
    expect(s.reg.stopped()).toEqual([]);
  });

  test("a stopped root starts a new server on the next call", async () => {
    const s = setup({ maxServers: 1 });
    const [a, b] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(5 * MIN);
    await s.use(b);
    await waitFor(() => !pidAlive(pa), 3000, "eviction of a");
    expect(s.spawns()).toBe(2);
    const again = await s.reg.acquire(env.root, a);
    expect(again.handle.pid).not.toBe(pa);
    expect(again.handle.status).toBe("running");
    expect(await again.handle.request("fake/state")).toBeDefined();
    again.release();
    expect(s.spawns()).toBe(3);
  });
});

describe("stopped servers", () => {
  const reasons = (r: ProviderRegistry) =>
    r.stopped().map((x) => ({ root: x.keyRoot, at: x.at, reason: x.reason }));
  const rootOf = (file: string) => file.slice(0, file.lastIndexOf("/"));

  test("an idle stop and an eviction are recorded, newest first, with engine and reason", async () => {
    const s = setup({ maxServers: 2, idleMs: 20 * MIN });
    const [a, b, c] = s.files;
    const pa = await s.use(a);
    await s.clock.advance(3 * MIN);
    await s.use(b);
    await s.clock.advance(3 * MIN);
    await s.use(c);
    await waitFor(() => !pidAlive(pa), 3000, "eviction of a");
    await s.clock.advance(20 * MIN); // b and c stop for idle time, b first
    expect(reasons(s.reg)).toEqual([
      { root: rootOf(c), at: 26 * MIN, reason: { kind: "idle" } },
      { root: rootOf(b), at: 23 * MIN, reason: { kind: "idle" } },
      { root: rootOf(a), at: 6 * MIN, reason: { kind: "cap", limit: 2 } },
    ]);
    expect(s.reg.stopped()[0]?.engine).toBe("fake-engine");
    expect(s.reg.stopped()[0]?.provider.id).toBe("fake");
  });

  test("a new start of the same root removes its record", async () => {
    const s = setup({ idleMs: MIN });
    const [a] = s.files;
    await s.use(a);
    await s.clock.advance(MIN);
    expect(s.reg.stopped()).toHaveLength(1);
    await s.use(a);
    expect(s.reg.stopped()).toEqual([]);
  });

  test("only the last five stops are kept", async () => {
    const s = setup({ idleMs: MIN });
    const files = [...s.files, repo(), repo(), repo(), repo()];
    for (const f of files) {
      const pid = await s.use(f);
      await s.clock.advance(MIN);
      await waitFor(() => !pidAlive(pid), 3000, "idle exit");
    }
    expect(reasons(s.reg).map((r) => r.root)).toEqual(files.slice(2).reverse().map(rootOf));
  });

  test("dispose is not recorded", async () => {
    const s = setup();
    await s.use(s.files[0]);
    await s.reg.dispose();
    expect(s.reg.stopped()).toEqual([]);
  });
});
