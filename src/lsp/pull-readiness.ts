import type { Clock, ReadinessResult, ReadinessTracker } from "./readiness";

interface Waiter {
  start: number;
  capMs: number;
  resolve(r: ReadinessResult): void;
  capTimer: unknown;
}

/**
 * Readiness for servers that send no progress and no push diagnostics, but answer
 * `textDocument/diagnostic`. The handle pulls each document it opens; the answer comes only
 * once the server has loaded the project of that document.
 *
 * Ready = at least one pull answered and none pending. Progress and pushes are ignored.
 * Pure: time comes from the injected clock.
 */
export class PullReadiness implements ReadinessTracker {
  private pending = new Set<number>();
  private nextToken = 1;
  private answered = false;
  private waiters = new Set<Waiter>();
  private busyFrom: number;

  constructor(private readonly clock: Clock) {
    this.busyFrom = clock.now();
  }

  busySince(): number {
    return this.busyFrom;
  }

  /** Forget everything, for example after a restart: answers to older pulls do not count. */
  reset(): void {
    this.pending.clear();
    this.answered = false;
    this.busyFrom = this.clock.now();
  }

  onProgress(_token: string | number, _kind: "begin" | "report" | "end"): void {}

  onDiagnostics(): void {}

  /** The pull itself marks the server busy; see `beginPull`. */
  noteOpen(): void {}

  /** Call when a pull for an opened document is sent. Returns the token for `endPull`. */
  beginPull(): number {
    if (this.isReady()) this.busyFrom = this.clock.now();
    const token = this.nextToken++;
    this.pending.add(token);
    return token;
  }

  /** Call when that pull got an answer (a result or an error). */
  endPull(token: number): void {
    if (!this.pending.delete(token)) return;
    this.answered = true;
    if (this.isReady()) for (const w of [...this.waiters]) this.finish(w, true);
  }

  isReady(): boolean {
    return this.answered && this.pending.size === 0;
  }

  waitReady(capMs: number): Promise<ReadinessResult> {
    return new Promise((resolve) => {
      const w: Waiter = { start: this.clock.now(), capMs, resolve, capTimer: undefined };
      this.waiters.add(w);
      w.capTimer = this.clock.setTimeout(() => this.finish(w, false), capMs);
      if (this.isReady()) this.finish(w, true);
    });
  }

  private finish(w: Waiter, ready: boolean): void {
    if (!this.waiters.delete(w)) return;
    this.clock.clearTimeout(w.capTimer);
    w.resolve({ ready, ms: ready ? this.clock.now() - w.start : w.capMs });
  }
}
