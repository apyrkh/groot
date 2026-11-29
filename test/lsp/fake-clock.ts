import type { Clock } from "../../src/lsp/readiness";

interface Timer {
  at: number;
  cb: () => void;
}

export class FakeClock implements Clock {
  time = 0;
  private timers = new Set<Timer>();
  now = () => this.time;
  setTimeout = (cb: () => void, ms: number) => {
    const t = { at: this.time + ms, cb };
    this.timers.add(t);
    return t;
  };
  clearTimeout = (h: unknown) => {
    this.timers.delete(h as Timer);
  };

  /** Moves time forward and runs due timers in order; awaits so promises settle. */
  async advance(ms: number): Promise<void> {
    const target = this.time + ms;
    for (;;) {
      const next = [...this.timers].filter((t) => t.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.timers.delete(next);
      this.time = next.at;
      next.cb();
      await Promise.resolve();
    }
    this.time = target;
    await Promise.resolve();
  }
}
