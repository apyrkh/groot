import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { utimesSync, writeFileSync } from "node:fs";
import { openDependents } from "../../src/core/dependents";
import { resolvePosition } from "../../src/core/position";
import { ProviderRegistry } from "../../src/core/registry";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime, type Runtime } from "../../src/runtime";
import { copyFixture } from "../fixture-helpers";

// ts-ls goldens and call patterns: the engine is pinned (tsgo has its own tests).
const runtime: Runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

interface Loc {
  uri: string;
  range: { start: { line: number; character: number } };
}

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function setup(name: "single" | "monorepo", opts: { ts7?: boolean } = {}) {
  const fx = copyFixture(name, opts);
  const registry = new ProviderRegistry({
    runtime,
    logger,
    providers: [createTsProvider({ logger, ...(opts.ts7 ? {} : { engine: "ts-ls" }) })],
  });
  cleanups.push(() => fx.cleanup());
  cleanups.push(() => registry.dispose());
  return { fx, registry };
}

const rel = (root: string, uri: string) => runtime.fromFileUri(uri).slice(root.length + 1);
const sorted = (root: string, locs: Loc[]) =>
  locs.map((l) => `${rel(root, l.uri)}:${l.range.start.line}`).sort();

/** pid -> all descendant pids, from `ps`. */
function descendants(pid: number): number[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number]);
  const out: number[] = [];
  const stack = [pid];
  while (stack.length) {
    const p = stack.pop() as number;
    for (const [c, parent] of rows) {
      if (parent === p) {
        out.push(c);
        stack.push(c);
      }
    }
  }
  return out;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("real engine: typescript-language-server", () => {
  test("single package: ready before the cap and a correct definition", async () => {
    const { fx, registry } = setup("single");
    const file = `${fx.dir}/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    const ready = await lease.handle.waitReady();
    expect(ready.ready).toBe(true);
    expect(ready.ms).toBeLessThan(15_000);
    // `add` in `add(1, 2)` on line 2
    const defs = await lease.handle.request<Loc[]>("textDocument/definition", {
      textDocument: { uri: runtime.toFileUri(file) },
      position: { line: 2, character: 22 },
    });
    expect(sorted(fx.dir, defs)).toEqual(["src/math.ts:0"]);
    lease.release();
  }, 30_000);

  test("outside edit: the next sync sends it and the resolved position answers on the new text", async () => {
    const { fx, registry } = setup("single");
    const file = `${fx.dir}/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.sync(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    // Another tool adds two lines above the call and an emoji (2 UTF-16 units) before it.
    writeFileSync(
      file,
      'import { add } from "./math";\n\n// edited elsewhere\nexport const total = ["😀", add(1, 2)];\n',
    );
    const old = Date.now() / 1000 - 60;
    utimesSync(file, old, old);
    const doc = await lease.handle.sync(file);
    expect(doc.version).toBe(2);
    // The caller still says line 3, but the call moved to line 4.
    const pos = resolvePosition(doc.text, { line: 3, symbol: "add" });
    if (!pos.ok) throw new Error(pos.error);
    expect(pos).toMatchObject({ line: 4, lspLine: 3, notes: ["(resolved at line 4)"] });
    const defs = await lease.handle.request<Loc[]>("textDocument/definition", {
      textDocument: { uri: runtime.toFileUri(file) },
      position: { line: pos.lspLine, character: pos.character },
    });
    expect(sorted(fx.dir, defs)).toEqual(["src/math.ts:0"]);
    lease.release();
  }, 30_000);

  test("monorepo: dependents are opened, then references are complete", async () => {
    const { fx, registry } = setup("monorepo");
    const file = `${fx.dir}/packages/core/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);

    const dep = await openDependents(runtime, lease.handle, "computeTotal");
    // app-a (build), app-b (build), app-b (spec)
    expect(dep.opened).toBe(3);
    expect(dep.capped).toBe(false);

    const refs = await lease.handle.request<Loc[]>("textDocument/references", {
      textDocument: { uri: runtime.toFileUri(file) },
      position: { line: 0, character: 20 },
      context: { includeDeclaration: true },
    });
    expect(sorted(fx.dir, refs)).toEqual([
      "packages/app-a/src/index.ts:0",
      "packages/app-a/src/index.ts:2",
      "packages/app-b/src/index.test.ts:0",
      "packages/app-b/src/index.test.ts:2",
      "packages/app-b/src/index.ts:0",
      "packages/app-b/src/index.ts:2",
      "packages/core/src/index.ts:0",
    ]);
    lease.release();
  }, 30_000);

  test("SIGKILL of the server: restart and the next call answers", async () => {
    const { fx, registry } = setup("single");
    const file = `${fx.dir}/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    const oldPid = lease.handle.pid as number;
    const oldKids = descendants(oldPid);
    expect(oldKids.length).toBeGreaterThan(0);
    process.kill(oldPid, "SIGKILL");
    const params = {
      textDocument: { uri: runtime.toFileUri(file) },
      position: { line: 2, character: 22 },
    };
    // The first call after the crash may fail with the "retry" error, or wait for the restart.
    let defs: Loc[] | undefined;
    for (let i = 0; i < 20 && !defs; i++) {
      defs = await lease.handle
        .request<Loc[]>("textDocument/definition", params)
        .catch(() => undefined);
      if (!defs) await new Promise((r) => setTimeout(r, 250));
    }
    expect(lease.handle.pid).not.toBe(oldPid);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    defs = await lease.handle.request<Loc[]>("textDocument/definition", params);
    expect(sorted(fx.dir, defs)).toEqual(["src/math.ts:0"]);
    // tsserver children of the killed server exit when their parent's pipes close.
    const end = Date.now() + 5000;
    while (oldKids.some(alive) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
    expect(oldKids.filter(alive)).toEqual([]);
    lease.release();
  }, 30_000);

  test("dispose: the server and its tsserver children are gone", async () => {
    const { fx, registry } = setup("single");
    const file = `${fx.dir}/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    const pid = lease.handle.pid as number;
    const kids = descendants(pid);
    expect(kids.length).toBeGreaterThan(0); // tsserver is running
    lease.release();
    const t = Date.now();
    await registry.dispose();
    expect(Date.now() - t).toBeLessThan(4000);
    await new Promise((r) => setTimeout(r, 300));
    for (const p of [pid, ...kids]) expect(alive(p)).toBe(false);
  }, 30_000);
});

describe("real engine: tsgo on a TS 7 workspace", () => {
  const defParams = (file: string) => ({
    textDocument: { uri: runtime.toFileUri(file) },
    position: { line: 2, character: 22 },
  });

  test("single package: tsgo by default, ready on the pull answer, a correct definition", async () => {
    const { fx, registry } = setup("single", { ts7: true });
    const file = `${fx.dir}/src/index.ts`;
    const t = Date.now();
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    const ready = await lease.handle.waitReady();
    expect(ready.ready).toBe(true);
    expect(Date.now() - t).toBeLessThan(5000);
    const info = lease.handle.statusInfo();
    expect(info.engine).toBe("tsgo");
    expect(info.detail).toMatch(/^TS 7\.\d+\.\d+ \(workspace\)$/);
    expect(lease.handle.caps.pullDiagnostics).toBe(true);
    const defs = await lease.handle.request<Loc[]>("textDocument/definition", defParams(file));
    expect(sorted(fx.dir, defs)).toEqual(["src/math.ts:0"]);
    lease.release();
  }, 30_000);

  test("monorepo: dependents are opened, then references are complete", async () => {
    const { fx, registry } = setup("monorepo", { ts7: true });
    const file = `${fx.dir}/packages/core/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    const dep = await openDependents(runtime, lease.handle, "computeTotal");
    expect(dep.opened).toBe(3);
    expect(dep.ready).toBe(true);
    const refs = await lease.handle.request<Loc[]>("textDocument/references", {
      textDocument: { uri: runtime.toFileUri(file) },
      position: { line: 0, character: 20 },
      context: { includeDeclaration: true },
    });
    expect(sorted(fx.dir, refs)).toEqual([
      "packages/app-a/src/index.ts:0",
      "packages/app-a/src/index.ts:2",
      "packages/app-b/src/index.test.ts:0",
      "packages/app-b/src/index.test.ts:2",
      "packages/app-b/src/index.ts:0",
      "packages/app-b/src/index.ts:2",
      "packages/core/src/index.ts:0",
    ]);
    lease.release();
  }, 30_000);

  test("SIGKILL of tsgo: restart and the next call answers", async () => {
    const { fx, registry } = setup("single", { ts7: true });
    const file = `${fx.dir}/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    const oldPid = lease.handle.pid as number;
    process.kill(oldPid, "SIGKILL");
    let defs: Loc[] | undefined;
    for (let i = 0; i < 20 && !defs; i++) {
      defs = await lease.handle
        .request<Loc[]>("textDocument/definition", defParams(file))
        .catch(() => undefined);
      if (!defs) await new Promise((r) => setTimeout(r, 250));
    }
    expect(lease.handle.pid).not.toBe(oldPid);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    defs = await lease.handle.request<Loc[]>("textDocument/definition", defParams(file));
    expect(sorted(fx.dir, defs)).toEqual(["src/math.ts:0"]);
    expect(lease.handle.statusInfo().engine).toBe("tsgo");
    lease.release();
  }, 30_000);

  test("dispose: tsgo is gone, with no child left", async () => {
    const { fx, registry } = setup("single", { ts7: true });
    const file = `${fx.dir}/src/index.ts`;
    const lease = await registry.acquire(fx.dir, file);
    await lease.handle.open(file);
    expect((await lease.handle.waitReady()).ready).toBe(true);
    const pid = lease.handle.pid as number;
    const kids = descendants(pid);
    lease.release();
    const t = Date.now();
    await registry.dispose();
    expect(Date.now() - t).toBeLessThan(4000);
    await new Promise((r) => setTimeout(r, 300));
    for (const p of [pid, ...kids]) expect(alive(p)).toBe(false);
  }, 30_000);
});
