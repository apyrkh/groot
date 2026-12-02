// The no-model self-test: for each task, setup on a fresh copy, the check must fail on the start
// state (answer tasks: on an empty reply), then pass on the reference solution.
import type { Task } from "./tasks";
import { cleanup, makeCopy } from "./workspace";

export interface SelfTestRow {
  task: string;
  ok: boolean;
  startReason: string;
  refReason: string;
  checkMs: number;
}

export async function selfTest(tasks: Task[]): Promise<SelfTestRow[]> {
  const rows: SelfTestRow[] = [];
  for (const t of tasks) {
    const ws = makeCopy(t.repo);
    try {
      t.setup?.(ws.dir);
      const start = t.check(ws.dir, "");
      const refText = t.reference(ws.dir);
      // The time of a passing check: every step runs.
      const t0 = performance.now();
      const after = t.check(ws.dir, refText);
      const checkMs = performance.now() - t0;
      const row = {
        task: t.id,
        ok: !start.pass && after.pass,
        startReason: start.reason.split("\n")[0] ?? "",
        refReason: after.reason.split("\n")[0] ?? "",
        checkMs,
      };
      rows.push(row);
      console.error(
        `${row.ok ? "ok  " : "FAIL"} ${t.id.padEnd(14)} check ${(row.checkMs / 1000).toFixed(1)} s  ` +
          `start: ${row.startReason}  reference: ${row.refReason}`,
      );
    } catch (e) {
      rows.push({ task: t.id, ok: false, startReason: "", refReason: String(e), checkMs: 0 });
      console.error(`FAIL ${t.id}: ${(e as Error).message}`);
    } finally {
      await cleanup(ws);
    }
  }
  return rows;
}
