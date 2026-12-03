// The no-model self-test: for each task, setup on a fresh copy, the check must fail on the start
// state (answer tasks: on an empty reply), then pass on the reference solution.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  const rename = tasks.find((t) => t.id === "tse-typename-rename");
  if (rename) rows.push(await websiteRenameCase(rename));
  const imports = tasks.find((t) => t.id === "vue-fix-imports");
  if (imports) rows.push(await wrongModuleCase(imports));
  return rows;
}

/** An extra case: the reference with `camelize` from `@vue/runtime-dom` must fail the check. */
async function wrongModuleCase(t: Task): Promise<SelfTestRow> {
  const id = `${t.id}+runtime-dom`;
  const ws = makeCopy(t.repo);
  try {
    t.setup?.(ws.dir);
    t.reference(ws.dir);
    const path = join(ws.dir, "packages/runtime-core/src/componentPropsValidation.ts");
    const text = readFileSync(path, "utf8").replace("  camelize,\n", "");
    writeFileSync(path, `import { camelize } from '@vue/runtime-dom'\n${text}`);
    const r = t.check(ws.dir, "");
    const row = {
      task: id,
      ok: !r.pass && r.reason.includes("imports from @vue/runtime-dom"),
      startReason: "",
      refReason: r.reason.split("\n")[0] ?? "",
      checkMs: 0,
    };
    console.error(`${row.ok ? "ok  " : "FAIL"} ${id.padEnd(14)} fails as wanted: ${row.refReason}`);
    return row;
  } catch (e) {
    console.error(`FAIL ${id}: ${(e as Error).message}`);
    return { task: id, ok: false, startReason: "", refReason: String(e), checkMs: 0 };
  } finally {
    await cleanup(ws);
  }
}

/** An extra case: the reference patch plus a renamed website `getTypeName` must fail the check. */
async function websiteRenameCase(t: Task): Promise<SelfTestRow> {
  const id = `${t.id}+website`;
  const ws = makeCopy(t.repo);
  try {
    t.reference(ws.dir);
    for (const f of ["utils.ts", "DataRenderer.tsx"]) {
      const path = join(ws.dir, "packages/website/src/components/ast", f);
      writeFileSync(path, readFileSync(path, "utf8").replace(/\bgetTypeName\b/g, "getTypeNameOf"));
    }
    const r = t.check(ws.dir, "");
    const row = {
      task: id,
      // Must fail on the website guard, not on an earlier step.
      ok: !r.pass && r.reason.startsWith("changed: packages/website"),
      startReason: "",
      refReason: r.reason.split("\n")[0] ?? "",
      checkMs: 0,
    };
    console.error(`${row.ok ? "ok  " : "FAIL"} ${id.padEnd(14)} fails as wanted: ${row.refReason}`);
    return row;
  } catch (e) {
    console.error(`FAIL ${id}: ${(e as Error).message}`);
    return { task: id, ok: false, startReason: "", refReason: String(e), checkMs: 0 };
  } finally {
    await cleanup(ws);
  }
}
