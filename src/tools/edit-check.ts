import { ImportingError } from "../core/notes";
import type { ServerAccess, ToolContext } from "../core/tool-core";
import type { FileWrite } from "../core/write-files";
import { CancelledError } from "../lsp/client";
import type { ServerHandle } from "../lsp/server-handle";
import { type DiagItem, toDiagItem } from "./format/diagnostics";
import type { EditErrors, FileDiag } from "./format/edit-errors";
import { displayPath } from "./format/shared";

/** Time the check may add to an edit call: the wait for the read before the write plus the read after it. */
export const CHECK_CAP_MS = 4000;
/** Below the open-document limit of a server (50), so the reads do not close each other's files. */
export const CHECK_MAX_FILES = 40;

const skipped = (reason: string): EditErrors => ({ state: "skipped", reason });
const SLOW = skipped(`the checker took longer than ${CHECK_CAP_MS / 1000} s`);

/** Errors and warnings only, as `lsp_diagnostics` shows by default. */
const shown = (items: readonly DiagItem[]) => items.filter((i) => i.level <= 2);
const keyOf = (i: DiagItem) => `${i.level}\0${i.code}\0${i.message}`;

/** Items of `after` that `before` does not hold as often: compared by code and message, not line. */
export function newItems(before: readonly DiagItem[], after: readonly DiagItem[]): DiagItem[] {
  const left = new Map<string, number>();
  for (const b of before) left.set(keyOf(b), (left.get(keyOf(b)) ?? 0) + 1);
  return after.filter((a) => {
    const n = left.get(keyOf(a)) ?? 0;
    if (n === 0) return true;
    left.set(keyOf(a), n - 1);
    return false;
  });
}

/**
 * The errors an edit adds to the files it writes, from the server `lsp_diagnostics` uses
 * (the `diagnostics` purpose). `startEditCheck` warms that server at the start of the call;
 * `before` reads the files before the write, `after` reads them again and compares. Both reads
 * share `CHECK_CAP_MS`; past it the check gives up and says so.
 */
export class EditCheck {
  private readonly stop = new AbortController();
  private readonly access: Promise<ServerAccess | EditErrors>;
  private spentMs = 0;
  private result: EditErrors | undefined;
  private snapshot = new Map<string, DiagItem[]>();

  constructor(
    private readonly ctx: ToolContext,
    file: string,
  ) {
    const signal = AbortSignal.any([ctx.signal, this.stop.signal]);
    this.access = ctx.server(file, { purpose: "diagnostics", signal }).then(
      (a): ServerAccess | EditErrors => {
        if (a.importStuck) return skipped("the checker has not finished importing the project");
        if (a.warmingMs !== undefined) return skipped("the checker is still warming up");
        return a;
      },
      (e: unknown): EditErrors => {
        if (e instanceof CancelledError) return SLOW;
        if (e instanceof ImportingError) return skipped("the checker is importing the project");
        return skipped(`the checker failed (${firstLine(e)})`);
      },
    );
    // Not awaited until `before`: a rejection is already turned into a result above.
    this.access.catch(() => {});
  }

  /**
   * Reads the files about to be written (those whose text changes, and a moved file). Never
   * throws: a failure is kept for `after`.
   */
  async before(writes: readonly FileWrite[]): Promise<void> {
    const paths = writes
      .filter((w) => w.moveTo !== undefined || w.newText !== w.oldText)
      .map((w) => w.path);
    if (paths.length > CHECK_MAX_FILES) {
      this.result = skipped(
        `${paths.length} files changed, the check covers up to ${CHECK_MAX_FILES}`,
      );
      this.stop.abort();
      return;
    }
    const r = await this.phase((handle, signal) => read(handle, paths, signal));
    if (r instanceof Map) this.snapshot = r;
    else this.result = r;
  }

  /**
   * Reads the written files again and returns the new errors. `moves` maps an old path to its
   * new one. Call after the write, inside `ctx.uncancellable`, unless the call was cancelled.
   */
  async after(root: string, moves: ReadonlyMap<string, string> = new Map()): Promise<EditErrors> {
    if (this.result) return this.result;
    const olds = [...this.snapshot.keys()];
    const r = await this.phase(async (handle, signal) => {
      // A moved file: the old path is gone, so its sync closes it; then the new path opens.
      for (const old of moves.keys()) await handle.sync(old).catch(() => {});
      return read(
        handle,
        olds.map((p) => moves.get(p) ?? p),
        signal,
      );
    });
    if (!(r instanceof Map)) return r;
    const items: FileDiag[] = [];
    for (const old of olds) {
      const now = moves.get(old) ?? old;
      const path = displayPath(root, now);
      for (const item of newItems(this.snapshot.get(old) ?? [], r.get(now) ?? [])) {
        items.push({ path, item });
      }
    }
    return { state: "checked", files: olds.length, items };
  }

  /** Runs one read with the rest of the cap; a timeout or a failure becomes the skipped result. */
  private async phase<T>(
    run: (handle: ServerHandle, signal: AbortSignal) => Promise<T | EditErrors>,
  ): Promise<T | EditErrors> {
    const start = Date.now();
    const timer = setTimeout(() => this.stop.abort(), Math.max(0, CHECK_CAP_MS - this.spentMs));
    const signal = AbortSignal.any([this.ctx.signal, this.stop.signal]);
    try {
      const access = await this.access;
      if (!("handle" in access)) return access;
      if (signal.aborted) return this.ctx.signal.aborted ? skipped("the call was cancelled") : SLOW;
      return await run(access.handle, signal);
    } catch (e) {
      if (this.ctx.signal.aborted) return skipped("the call was cancelled");
      if (e instanceof CancelledError) return SLOW;
      return skipped(`the checker failed (${firstLine(e)})`);
    } finally {
      clearTimeout(timer);
      this.spentMs += Date.now() - start;
    }
  }
}

export function startEditCheck(ctx: ToolContext, file: string): EditCheck {
  return new EditCheck(ctx, file);
}

/** Opens every file first (no readiness wait per file), then reads them all at once. */
async function read(
  handle: ServerHandle,
  paths: readonly string[],
  signal: AbortSignal,
): Promise<Map<string, DiagItem[]> | EditErrors> {
  for (const p of paths) await handle.sync(p);
  const results = await Promise.all(paths.map((p) => handle.diagnostics(p, signal)));
  if (results.some((r) => !r.fresh)) return skipped("the checker was still updating");
  return new Map(paths.map((p, i) => [p, shown((results[i]?.items ?? []).map(toDiagItem))]));
}

const firstLine = (e: unknown) =>
  ((e instanceof Error ? e.message : String(e)).split("\n")[0] as string).slice(0, 120);
