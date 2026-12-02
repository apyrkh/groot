import type { Clock, ReadinessResult, ReadinessTracker } from "./readiness";

interface Waiter {
  start: number;
  capMs: number;
  resolve(r: ReadinessResult): void;
  capTimer: unknown;
}

/**
 * Readiness for servers that name the moment they are ready with a notification (for example
 * the end of a build import). Ready = the engine's signal came; it stays ready until a reset
 * (restart). Progress, diagnostics and opens are ignored: the server queues requests behind its
 * own work. Pure: time comes from the injected clock.
 */
export class SignalReadiness implements ReadinessTracker {
  private signalled = false;
  private waiters = new Set<Waiter>();
  private busyFrom: number;

  /** `since`: when the server started, if before now. */
  constructor(
    private readonly clock: Clock,
    since = clock.now(),
  ) {
    this.busyFrom = since;
  }

  /** When the server started or restarted. */
  busySince(): number {
    return this.busyFrom;
  }

  /** A restart: not ready until the new process sends the signal. Waiters keep waiting. */
  reset(): void {
    this.signalled = false;
    this.busyFrom = this.clock.now();
  }

  /** The engine's ready notification came. */
  signal(): void {
    this.signalled = true;
    for (const w of [...this.waiters]) this.finish(w, true);
  }

  onProgress(_token: string | number, _kind: "begin" | "report" | "end"): void {}

  onDiagnostics(): void {}

  noteOpen(): void {}

  isReady(): boolean {
    return this.signalled;
  }

  waitReady(capMs: number): Promise<ReadinessResult> {
    return new Promise((resolve) => {
      const w: Waiter = { start: this.clock.now(), capMs, resolve, capTimer: undefined };
      this.waiters.add(w);
      w.capTimer = this.clock.setTimeout(() => this.finish(w, false), capMs);
      if (this.signalled) this.finish(w, true);
    });
  }

  private finish(w: Waiter, ready: boolean): void {
    if (!this.waiters.delete(w)) return;
    this.clock.clearTimeout(w.capTimer);
    w.resolve({ ready, ms: ready ? this.clock.now() - w.start : w.capMs });
  }
}
