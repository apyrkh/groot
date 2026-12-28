import { CancelledError } from "./client";
import type { Clock } from "./readiness";

export interface LspDiagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  /** 1 error, 2 warning, 3 information, 4 hint. Missing means error. */
  severity?: number;
  code?: number | string;
  source?: string;
  message: string;
}

export const DIAGNOSTICS_QUIET_MS = 300;
/** Long: the command cannot answer later, and a large project takes many seconds to check. */
export const DIAGNOSTICS_CAP_MS = 30_000;

interface Entry {
  version: number | undefined;
  items: LspDiagnostic[];
  at: number;
  /** Event order, to compare with the last open/change of the same path. */
  seq: number;
}

/**
 * A file the engine cannot check as its own project would (see `EngineSetup.diagnosticsCheck`):
 * it gets no diagnostics, only this reason.
 */
export interface NotChecked {
  /** Absolute path of the config that the file belongs to. */
  config: string;
  /** Why it was not checked, after the config's name: `which <server> cannot load; …`. */
  why: string;
}

export interface DiagnosticsResult {
  items: LspDiagnostic[];
  /** False when the cap was hit and `items` may belong to an older document version. */
  fresh: boolean;
  /** Time spent waiting. */
  ms: number;
  /** Set when the file was not checked: `items` is then empty. */
  notChecked?: NotChecked;
}

/**
 * Latest pushed diagnostics per file, with the document version each belongs to.
 * `wait` returns only a result for the wanted version or newer.
 */
export class DiagnosticsCache {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<(path: string) => void>();
  /** Event counter: publishes and opens/changes, in the order they happen. */
  private seq = 0;
  /** Per path, the `seq` of the last open/change sent (for publishes without a version). */
  private readonly changedSeq = new Map<string, number>();

  constructor(
    private readonly clock: Clock,
    private readonly quietMs = DIAGNOSTICS_QUIET_MS,
    private readonly capMs = DIAGNOSTICS_CAP_MS,
  ) {}

  publish(path: string, version: number | undefined, items: LspDiagnostic[]): void {
    const old = this.entries.get(path);
    // A late publish for an older version must not replace a newer result.
    if (old?.version !== undefined && version !== undefined && version < old.version) return;
    this.entries.set(path, { version, items, at: this.clock.now(), seq: ++this.seq });
    for (const l of [...this.listeners]) l(path);
  }

  /** A document was opened or changed: its older version-less publishes are stale now. */
  noteChange(path: string): void {
    this.changedSeq.set(path, ++this.seq);
  }

  /** The document is closed (versions restart on reopen) or the server restarted. */
  drop(path: string): void {
    this.entries.delete(path);
    this.changedSeq.delete(path);
  }

  clear(): void {
    this.entries.clear();
    this.changedSeq.clear();
  }

  private fresh(path: string, minVersion: number): Entry | undefined {
    const e = this.entries.get(path);
    if (!e) return undefined;
    if (e.version !== undefined) return e.version >= minVersion ? e : undefined;
    return e.seq > (this.changedSeq.get(path) ?? 0) ? e : undefined;
  }

  wait(path: string, minVersion: number, signal?: AbortSignal): Promise<DiagnosticsResult> {
    const { clock } = this;
    const start = clock.now();
    return new Promise((resolve, reject) => {
      let quiet: unknown;
      let seen: Entry | undefined;
      const finish = (ok: boolean) => {
        cleanup();
        const e = this.entries.get(path);
        resolve({ items: e?.items ?? [], fresh: ok, ms: clock.now() - start });
      };
      const check = () => {
        const e = this.fresh(path, minVersion);
        if (!e || e === seen) return;
        seen = e;
        if (quiet !== undefined) clock.clearTimeout(quiet);
        // The quiet time counts from the publish, so an old result returns at once.
        const left = Math.max(0, this.quietMs - (clock.now() - e.at));
        quiet = clock.setTimeout(() => finish(true), left);
      };
      const listener = (p: string) => {
        if (p === path) check();
      };
      const cap = clock.setTimeout(() => finish(false), this.capMs);
      const onAbort = () => {
        cleanup();
        reject(new CancelledError());
      };
      const cleanup = () => {
        this.listeners.delete(listener);
        clock.clearTimeout(cap);
        if (quiet !== undefined) clock.clearTimeout(quiet);
        signal?.removeEventListener("abort", onAbort);
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener("abort", onAbort, { once: true });
      this.listeners.add(listener);
      check();
    });
  }
}
