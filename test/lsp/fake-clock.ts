import { type Clock, systemClock } from "../../src/lsp/readiness";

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

/**
 * The real clock, except for the timers of exactly `ms`: it counts them, and with `hold` they run
 * only when the test calls `fire`. For a deadline next to real processes: the test waits for the
 * event before it, so the speed of the machine does not matter.
 */
export class WatchedClock implements Clock {
  /** Timers of `ms` set so far. */
  started = 0;
  private readonly held = new Set<() => void>();
  now = systemClock.now;

  constructor(
    private readonly ms: number,
    private readonly hold = false,
  ) {}

  /** Held timers that were not cleared. */
  get pending(): number {
    return this.held.size;
  }

  setTimeout = (cb: () => void, ms: number): unknown => {
    if (ms !== this.ms) return systemClock.setTimeout(cb, ms);
    this.started++;
    if (!this.hold) return systemClock.setTimeout(cb, ms);
    // A function of its own per timer, so clearing one never clears another.
    const timer = () => cb();
    this.held.add(timer);
    return timer;
  };

  clearTimeout = (h: unknown): void => {
    if (!this.held.delete(h as () => void)) systemClock.clearTimeout(h);
  };

  /** Runs the held timers. */
  fire(): void {
    const due = [...this.held];
    this.held.clear();
    for (const cb of due) cb();
  }
}
