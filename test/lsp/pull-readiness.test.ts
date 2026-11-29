import { describe, expect, test } from "bun:test";
import { PullReadiness } from "../../src/lsp/pull-readiness";
import type { ReadinessResult } from "../../src/lsp/readiness";
import { FakeClock } from "./fake-clock";

function setup() {
  const clock = new FakeClock();
  const r = new PullReadiness(clock);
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

describe("PullReadiness", () => {
  test("ready when the pull for the opened file is answered, with no quiet time", async () => {
    const s = setup();
    const t = s.r.beginPull();
    s.wait();
    await s.clock.advance(200);
    expect(s.result).toBeUndefined();
    s.r.endPull(t);
    await s.clock.advance(0);
    expect(s.result).toEqual({ ready: true, ms: 200 });
    expect(s.r.isReady()).toBe(true);
  });

  test("not ready before any pull; progress and pushes change nothing", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    s.r.onDiagnostics();
    s.r.noteOpen();
    expect(s.r.isReady()).toBe(false);
    s.wait(1000);
    await s.clock.advance(1000);
    expect(s.result).toEqual({ ready: false, ms: 1000 });
  });

  test("dependents: the wait ends when the last of three pulls is answered", async () => {
    const s = setup();
    const first = s.r.beginPull();
    s.r.endPull(first);
    await s.clock.advance(1000);
    const tokens = [s.r.beginPull(), s.r.beginPull(), s.r.beginPull()];
    expect(s.r.isReady()).toBe(false);
    expect(s.r.busySince()).toBe(1000);
    s.wait();
    await s.clock.advance(100);
    s.r.endPull(tokens[0] as number);
    await s.clock.advance(50);
    s.r.endPull(tokens[1] as number);
    expect(s.result).toBeUndefined();
    await s.clock.advance(150);
    s.r.endPull(tokens[2] as number);
    await s.clock.advance(0);
    expect(s.result).toEqual({ ready: true, ms: 300 });
  });

  test("reset drops pending pulls: an old answer does not count", async () => {
    const s = setup();
    const old = s.r.beginPull();
    s.wait();
    await s.clock.advance(100);
    s.r.reset();
    expect(s.r.busySince()).toBe(100);
    s.r.endPull(old);
    await s.clock.advance(0);
    expect(s.result).toBeUndefined();
    const fresh = s.r.beginPull();
    s.r.endPull(fresh);
    await s.clock.advance(0);
    expect(s.result?.ready).toBe(true);
  });

  test("an answer counted twice does not break the count", async () => {
    const s = setup();
    const a = s.r.beginPull();
    const b = s.r.beginPull();
    s.r.endPull(a);
    s.r.endPull(a);
    expect(s.r.isReady()).toBe(false);
    s.r.endPull(b);
    expect(s.r.isReady()).toBe(true);
  });
});
