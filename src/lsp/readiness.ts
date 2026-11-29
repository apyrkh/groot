export interface Clock {
  now(): number;
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const systemClock: Clock = {
  now: () => performance.now(),
  setTimeout: (cb, ms) => {
    const t = setTimeout(cb, ms);
    t.unref?.();
    return t;
  },
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface ReadinessResult {
  ready: boolean;
  /** Time spent waiting in this call. */
  ms: number;
}

/** What the server handle needs from a readiness strategy. */
export interface ReadinessTracker {
  busySince(): number;
  reset(): void;
  onProgress(token: string | number, kind: "begin" | "report" | "end"): void;
  onDiagnostics(): void;
  noteOpen(): void;
  isReady(): boolean;
  waitReady(capMs: number): Promise<ReadinessResult>;
}

interface Waiter {
  start: number;
  capMs: number;
  resolve(r: ReadinessResult): void;
  timer: unknown;
  capTimer: unknown;
}

/**
 * Tracks when a language server has really loaded its projects.
 *
 * Ready = at least one progress token began, all begun tokens ended, and `quietMs` passed
 * with no progress message. A server that sends no progress is ready `quietMs` after its
 * first diagnostics for an opened document. A new begin makes it not ready again.
 * Pure: time comes from the injected clock.
 */
export class Readiness implements ReadinessTracker {
  private active = new Set<string>();
  private began = 0;
  private lastProgress = 0;
  private diagnosticsAt: number | undefined;
  private graceUntil = 0;
  private waiters = new Set<Waiter>();
  private busyFrom: number;

  constructor(
    private readonly quietMs: number,
    private readonly clock: Clock,
  ) {
    this.busyFrom = clock.now();
  }

  /** Clock time when it last became busy (creation, reset, or a progress or an open after ready). */
  busySince(): number {
    return this.busyFrom;
  }

  /** Forget everything, for example after a restart. Waiters keep waiting. */
  reset(): void {
    this.active.clear();
    this.began = 0;
    this.lastProgress = 0;
    this.diagnosticsAt = undefined;
    this.graceUntil = 0;
    this.busyFrom = this.clock.now();
    this.evaluate();
  }

  onProgress(token: string | number, kind: "begin" | "report" | "end"): void {
    const key = String(token);
    const wasReady = this.isReady();
    this.lastProgress = this.clock.now();
    if (kind === "begin") {
      // Back-to-back loads (end, then a begin within quietMs) stay one busy period.
      if (wasReady) this.busyFrom = this.lastProgress;
      this.began++;
      this.active.add(key);
    } else if (kind === "end") {
      this.active.delete(key);
    }
    this.evaluate();
  }

  /** Call for diagnostics of a document groot opened. */
  onDiagnostics(): void {
    this.diagnosticsAt ??= this.clock.now();
    this.evaluate();
  }

  /** Call right after a didOpen: a begin that has not arrived yet must not be missed. */
  noteOpen(): void {
    if (this.isReady()) this.busyFrom = this.clock.now();
    this.graceUntil = this.clock.now() + this.quietMs;
    this.evaluate();
  }

  isReady(): boolean {
    const at = this.readyAt();
    return at !== undefined && this.clock.now() >= at;
  }

  /** Resolves when ready, or `{ ready: false }` after `capMs`. */
  waitReady(capMs: number): Promise<ReadinessResult> {
    return new Promise((resolve) => {
      const w: Waiter = {
        start: this.clock.now(),
        capMs,
        resolve,
        timer: undefined,
        capTimer: undefined,
      };
      this.waiters.add(w);
      w.capTimer = this.clock.setTimeout(() => this.finish(w, false), capMs);
      this.check(w);
    });
  }

  private readyAt(): number | undefined {
    if (this.began > 0) {
      if (this.active.size > 0) return undefined;
      return Math.max(this.lastProgress + this.quietMs, this.graceUntil);
    }
    if (this.diagnosticsAt !== undefined) {
      return Math.max(this.diagnosticsAt + this.quietMs, this.graceUntil);
    }
    return undefined;
  }

  private evaluate(): void {
    for (const w of [...this.waiters]) this.check(w);
  }

  private check(w: Waiter): void {
    if (!this.waiters.has(w)) return;
    if (w.timer !== undefined) this.clock.clearTimeout(w.timer);
    w.timer = undefined;
    const at = this.readyAt();
    if (at === undefined) return;
    const now = this.clock.now();
    if (now >= at) this.finish(w, true);
    else w.timer = this.clock.setTimeout(() => this.check(w), at - now);
  }

  private finish(w: Waiter, ready: boolean): void {
    if (!this.waiters.delete(w)) return;
    if (w.timer !== undefined) this.clock.clearTimeout(w.timer);
    this.clock.clearTimeout(w.capTimer);
    w.resolve({ ready, ms: ready ? this.clock.now() - w.start : w.capMs });
  }
}
