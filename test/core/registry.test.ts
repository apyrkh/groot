import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderRegistry } from "../../src/core/registry";
import { resolveKeyRoot } from "../../src/core/root-key";
import type { Runtime } from "../../src/runtime";
import { makeEnv, pidAlive, sleep, type TestEnv, waitFor } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";

let env: TestEnv;
let reg: ProviderRegistry | undefined;
const extraDirs: string[] = [];

afterEach(async () => {
  await reg?.dispose();
  reg = undefined;
  env.cleanup();
  for (const d of extraDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(scenario: Scenario = {}, over: { idleMs?: number } = {}) {
  env = makeEnv(scenario);
  let spawns = 0;
  const pids: number[] = [];
  const runtime: Runtime = {
    ...env.runtime,
    spawn: (...a) => {
      spawns++;
      const proc = env.runtime.spawn(...a);
      if (proc.pid !== undefined) pids.push(proc.pid);
      return proc;
    },
  };
  reg = new ProviderRegistry({
    runtime,
    logger: env.logger,
    providers: [env.provider],
    ...over,
  });
  return { reg, spawns: () => spawns, pids: () => pids };
}

const tmp = () => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "groot-reg-")));
  extraDirs.push(d);
  return d;
};

describe("registry", () => {
  test("no server starts at creation", () => {
    const s = setup();
    expect(s.spawns()).toBe(0);
    expect(s.reg.size).toBe(0);
  });

  test("lazy start on the first call", async () => {
    const s = setup();
    const lease = await s.reg.acquire(env.root, env.file("a.fake"));
    expect(s.spawns()).toBe(1);
    expect(lease.handle.root).toBe(env.root);
    lease.release();
  });

  test("concurrent first calls share one spawn", async () => {
    const s = setup();
    const f = env.file("a.fake");
    const leases = await Promise.all([s.reg.acquire(env.root, f), s.reg.acquire(env.root, f)]);
    expect(s.spawns()).toBe(1);
    expect(leases[0].handle).toBe(leases[1].handle);
    for (const l of leases) l.release();
  });

  test("a symlinked root uses the same server", async () => {
    const s = setup();
    const f = env.file("a.fake");
    const link = `${env.root}-link`;
    symlinkSync(env.root, link);
    extraDirs.push(link);
    const a = await s.reg.acquire(env.root, f);
    const b = await s.reg.acquire(link, `${link}/a.fake`);
    expect(s.spawns()).toBe(1);
    expect(a.handle).toBe(b.handle);
    a.release();
    b.release();
  });

  test("relative file paths resolve against the root", async () => {
    const s = setup();
    env.file("sub/a.fake");
    const lease = await s.reg.acquire(env.root, "sub/a.fake");
    expect(lease.handle.root).toBe(env.root);
    lease.release();
  });

  test("a file in another git repo gets its own server rooted at that repo", async () => {
    const s = setup();
    const other = tmp();
    mkdirSync(join(other, ".git"));
    mkdirSync(join(other, "src"));
    const f = join(other, "src", "x.fake");
    await Bun.write(f, "x");
    const inside = await s.reg.acquire(env.root, env.file("a.fake"));
    const outside = await s.reg.acquire(env.root, f);
    expect(s.spawns()).toBe(2);
    expect(outside.handle.root).toBe(other);
    expect(outside.handle).not.toBe(inside.handle);
    inside.release();
    outside.release();
  });

  test("outside root without git: nearest provider root marker", async () => {
    setup();
    const other = tmp();
    mkdirSync(join(other, "pkg", "src"), { recursive: true });
    await Bun.write(join(other, "pkg", "fake.root"), "");
    const f = join(other, "pkg", "src", "x.fake");
    await Bun.write(f, "x");
    const key = await resolveKeyRoot(env.runtime, env.provider, env.root, f);
    expect(key).toBe(join(other, "pkg"));
  });

  test("unsupported extension: clear error and no spawn", async () => {
    const s = setup();
    const err = (await s.reg.acquire(env.root, "main.py").catch((e) => e)) as Error;
    expect(err.message).toBe("no provider for .py (supported: .fake)");
    expect(s.spawns()).toBe(0);
  });

  test("idle shutdown, then the next call starts a new server", async () => {
    const s = setup({}, { idleMs: 200 });
    const f = env.file("a.fake");
    const lease = await s.reg.acquire(env.root, f);
    const pid = lease.handle.pid;
    lease.release();
    await waitFor(() => !pidAlive(pid), 3000, "idle exit");
    expect(s.reg.size).toBe(0);
    const again = await s.reg.acquire(env.root, f);
    expect(s.spawns()).toBe(2);
    again.release();
  });

  test("a call in flight blocks idle shutdown", async () => {
    const s = setup({}, { idleMs: 150 });
    const lease = await s.reg.acquire(env.root, env.file("a.fake"));
    await sleep(500);
    expect(pidAlive(lease.handle.pid)).toBe(true);
    expect(await lease.handle.request("fake/state")).toBeDefined();
    lease.release();
    lease.release(); // double release is harmless
    await waitFor(() => !pidAlive(lease.handle.pid), 3000, "idle exit");
  });

  test("dispose shuts everything down, is idempotent and refuses new calls", async () => {
    const s = setup();
    const a = await s.reg.acquire(env.root, env.file("a.fake"));
    const other = tmp();
    mkdirSync(join(other, ".git"));
    await Bun.write(join(other, "b.fake"), "x");
    const b = await s.reg.acquire(env.root, join(other, "b.fake"));
    const pids = [a.handle.pid, b.handle.pid];
    await s.reg.dispose();
    await s.reg.dispose();
    for (const p of pids) expect(pidAlive(p)).toBe(false);
    expect(await s.reg.acquire(env.root, "a.fake").catch((e: Error) => e.message)).toContain(
      "shutting down",
    );
  });

  test("dispose while a server is still starting kills it at once", async () => {
    const s = setup({ initDelayMs: 10_000 });
    const p = s.reg.acquire(env.root, env.file("a.fake")).catch((e: Error) => e);
    await waitFor(() => s.pids().length === 1, 3000, "spawn");
    const t = Date.now();
    await s.reg.dispose();
    expect(Date.now() - t).toBeLessThan(1500);
    expect(await p).toBeInstanceOf(Error);
    expect(s.spawns()).toBe(1);
    await waitFor(() => !pidAlive(s.pids()[0]), 2000, "process gone");
  });

  test("a failed start is not remembered", async () => {
    const s = setup();
    env.provider.engine = () => ({
      id: "bad",
      prepare: async () => {
        throw new Error("no binary");
      },
    });
    await expect(s.reg.acquire(env.root, env.file("a.fake"))).rejects.toThrow("no binary");
    expect(s.reg.size).toBe(0);
  });
});
