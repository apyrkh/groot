import { describe, expect, test } from "bun:test";
import { Readiness, type ReadinessResult } from "../../src/lsp/readiness";
import { FakeClock } from "./fake-clock";

function setup() {
  const clock = new FakeClock();
  const r = new Readiness(500, clock);
  let result: ReadinessResult | undefined;
  const wait = (cap = 15_000) => {
    result = undefined;
    r.waitReady(cap).then((x) => {
      result = x;
    });
  };
  return {
    clock,
    r,
    wait,
    get result() {
      return result;
    },
  };
}

describe("Readiness", () => {
  test("many tokens: ready 500 ms after the last end, not after the first", async () => {
    const s = setup();
    s.r.noteOpen();
    s.wait();
    await s.clock.advance(200);
    for (const t of ["a", "b", "c"]) s.r.onProgress(t, "begin");
    await s.clock.advance(800); // 1.0 s
    s.r.onProgress("a", "end");
    await s.clock.advance(400); // 1.4 s
    s.r.onProgress("b", "end");
    await s.clock.advance(600); // 2.0 s
    expect(s.result).toBeUndefined();
    s.r.onProgress("c", "end");
    await s.clock.advance(499);
    expect(s.result).toBeUndefined();
    await s.clock.advance(1);
    expect(s.result?.ready).toBe(true);
    expect(s.result?.ms).toBe(2500);
  });

  test("report messages keep the quiet timer running", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.wait();
    await s.clock.advance(100);
    s.r.onProgress("a", "end");
    await s.clock.advance(300);
    s.r.onProgress("a", "report");
    await s.clock.advance(499);
    expect(s.result).toBeUndefined();
    await s.clock.advance(1);
    expect(s.result?.ready).toBe(true);
  });

  test("a token that never ends hits the cap", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.wait(15_000);
    await s.clock.advance(14_999);
    expect(s.result).toBeUndefined();
    await s.clock.advance(1);
    expect(s.result).toEqual({ ready: false, ms: 15_000 });
  });

  test("no progress: ready 500 ms after first diagnostics", async () => {
    const s = setup();
    s.r.noteOpen();
    s.wait();
    await s.clock.advance(300);
    s.r.onDiagnostics();
    await s.clock.advance(499);
    expect(s.result).toBeUndefined();
    await s.clock.advance(1);
    expect(s.result).toEqual({ ready: true, ms: 800 });
  });

  test("no progress and no diagnostics: cap", async () => {
    const s = setup();
    s.wait(2000);
    await s.clock.advance(2000);
    expect(s.result).toEqual({ ready: false, ms: 2000 });
  });

  test("a new begin after ready makes it busy again", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    await s.clock.advance(600);
    expect(s.r.isReady()).toBe(true);
    s.r.onProgress("b", "begin");
    expect(s.r.isReady()).toBe(false);
    s.wait();
    await s.clock.advance(1000);
    expect(s.result).toBeUndefined();
    s.r.onProgress("b", "end");
    await s.clock.advance(500);
    expect(s.result?.ready).toBe(true);
  });

  test("grace after an open delays the verdict", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    await s.clock.advance(2000);
    expect(s.r.isReady()).toBe(true);
    s.r.noteOpen();
    expect(s.r.isReady()).toBe(false);
    s.wait();
    await s.clock.advance(499);
    expect(s.result).toBeUndefined();
    await s.clock.advance(1);
    expect(s.result).toEqual({ ready: true, ms: 500 });
  });

  test("already ready resolves at once", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    await s.clock.advance(600);
    s.wait();
    await s.clock.advance(0);
    expect(s.result).toEqual({ ready: true, ms: 0 });
  });

  test("reset forgets state", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    await s.clock.advance(600);
    s.r.reset();
    expect(s.r.isReady()).toBe(false);
  });

  test("several waiters resolve together", async () => {
    const s = setup();
    const out: boolean[] = [];
    s.r.waitReady(15_000).then((x) => out.push(x.ready));
    s.r.waitReady(15_000).then((x) => out.push(x.ready));
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    await s.clock.advance(500);
    expect(out).toEqual([true, true]);
  });
});

describe("Readiness.busySince", () => {
  test("starts at creation and moves on a new busy period only", async () => {
    const s = setup();
    expect(s.r.busySince()).toBe(0);
    await s.clock.advance(1000);
    s.r.onProgress("a", "begin"); // not ready yet: same period as the start
    expect(s.r.busySince()).toBe(0);
    await s.clock.advance(300);
    s.r.onProgress("b", "begin"); // a token is active: same period
    s.r.onProgress("a", "end");
    s.r.onProgress("b", "end");
    await s.clock.advance(100);
    s.r.onProgress("c", "begin"); // back-to-back load inside quietMs: same period
    s.r.onProgress("c", "end");
    expect(s.r.busySince()).toBe(0);
    await s.clock.advance(600);
    expect(s.r.isReady()).toBe(true);
    expect(s.r.busySince()).toBe(0);
    s.r.onProgress("d", "begin"); // after ready: a new busy period
    expect(s.r.busySince()).toBe(2000);
  });

  test("an open after ready starts a new busy period; reset starts one too", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    await s.clock.advance(2000);
    expect(s.r.isReady()).toBe(true);
    s.r.noteOpen();
    expect(s.r.busySince()).toBe(2000);
    await s.clock.advance(100);
    s.r.noteOpen(); // still inside the grace time: no new period
    expect(s.r.busySince()).toBe(2000);
    await s.clock.advance(500);
    s.r.reset();
    expect(s.r.busySince()).toBe(2600);
  });
});
