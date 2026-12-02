import { describe, expect, test } from "bun:test";
import type { ReadinessResult } from "../../src/lsp/readiness";
import { SignalReadiness } from "../../src/lsp/signal-readiness";
import { FakeClock } from "./fake-clock";

function setup() {
  const clock = new FakeClock();
  const r = new SignalReadiness(clock);
  let result: ReadinessResult | undefined;
  const wait = (cap = 30_000) => {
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

describe("SignalReadiness", () => {
  test("ready exactly at the signal", async () => {
    const s = setup();
    s.wait();
    await s.clock.advance(4000);
    expect(s.result).toBeUndefined();
    s.r.signal();
    await s.clock.advance(0);
    expect(s.result).toEqual({ ready: true, ms: 4000 });
    expect(s.r.isReady()).toBe(true);
  });

  test("progress, diagnostics and opens change nothing", async () => {
    const s = setup();
    s.r.onProgress("a", "begin");
    s.r.onProgress("a", "end");
    s.r.onDiagnostics();
    s.r.noteOpen();
    expect(s.r.isReady()).toBe(false);
    s.r.signal();
    s.r.onProgress("b", "begin");
    s.r.noteOpen();
    expect(s.r.isReady()).toBe(true);
  });

  test("the wait ends at the cap with no signal", async () => {
    const s = setup();
    s.wait(1000);
    await s.clock.advance(1000);
    expect(s.result).toEqual({ ready: false, ms: 1000 });
  });

  test("a wait after the signal is ready at once", async () => {
    const s = setup();
    s.r.signal();
    s.wait();
    await s.clock.advance(0);
    expect(s.result).toEqual({ ready: true, ms: 0 });
  });

  test("reset makes it not ready and moves busySince", async () => {
    const s = setup();
    s.r.signal();
    await s.clock.advance(500);
    s.r.reset();
    expect(s.r.isReady()).toBe(false);
    expect(s.r.busySince()).toBe(500);
  });

  test("busySince starts at the given start time", () => {
    const clock = new FakeClock();
    clock.time = 900;
    expect(new SignalReadiness(clock, 100).busySince()).toBe(100);
  });
});
