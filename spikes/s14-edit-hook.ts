// S14 (edit-hook-spike): what does an after-edit error report cost per edit, on hono?
// Usage: bun spikes/s14-edit-hook.ts <hono-copy-dir> [runs=3]
// The dir is a throw-away copy of the hono bench clone (the script edits and resets it).
// Options timed: project tsc, tsgo CLI, cold groot (new core per edit), warm groot (one core).
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createToolCore } from "../src/core/tool-core.ts";
import { createLogger } from "../src/logger.ts";
import { createTsProvider } from "../src/providers/ts/index.ts";
import { detectRuntime, type Runtime } from "../src/runtime/index.ts";
import { allTools } from "../src/tools/index.ts";
import { median } from "./lib/lsp.ts";

const DIR = process.argv[2] ?? "";
const RUNS = Number(process.argv[3] ?? 3);
if (!DIR) throw new Error("usage: bun spikes/s14-edit-hook.ts <hono-copy-dir> [runs]");
const FILE = "src/utils/url.ts";
const abs = join(DIR, FILE);
const orig = readFileSync(abs, "utf8");
const EDITS: Record<string, string> = {
  "same-file type error": `${orig}\nexport const s14Bad: number = "x";\n`,
  "mid-rename (export renamed, callers not yet)": orig.replace(/export const mergePath/, "export const joinPaths"),
};
const quiet: Runtime = { ...detectRuntime(), writeStderr: () => {} };
const core = () => {
  const logger = createLogger(quiet, "error");
  return createToolCore({ runtime: quiet, logger, providers: [createTsProvider({ logger })], tools: allTools, version: "s14" });
};
const ms = (t: number) => Math.round(performance.now() - t);
const tscLines = (bin: string) => {
  const t = performance.now();
  const r = spawnSync(join(DIR, "node_modules/.bin", bin), ["--noEmit", "-p", "tsconfig.spec.json"], { cwd: DIR, encoding: "utf8" });
  return { ms: ms(t), errors: r.stdout.split("\n").filter((l) => /error TS/.test(l)).map((l) => l.replace(/\(\d+,\d+\)/, "")) };
};
const strip = (s: string) => s.replaceAll(DIR, "<ws>");

const out: Record<string, unknown> = { date: new Date().toISOString(), runs: RUNS, file: FILE };
const baseline = { tsc: tscLines("tsc"), tsgo: tscLines("tsgo") };
out.baseline = { tscErrors: baseline.tsc.errors.length, tsgoErrors: baseline.tsgo.errors.length, tsgoOnly: baseline.tsgo.errors.filter((e) => !baseline.tsc.errors.includes(e)) };
const res: Record<string, unknown> = {};
for (const [name, text] of Object.entries(EDITS)) {
  const r: Record<string, unknown> = {};
  writeFileSync(abs, text);
  try {
    const tsc = Array.from({ length: RUNS }, () => tscLines("tsc"));
    const tsgo = Array.from({ length: RUNS }, () => tscLines("tsgo"));
    r.tsc = { ms: tsc.map((x) => x.ms), newErrors: tsc[0]!.errors.filter((e) => !baseline.tsc.errors.includes(e)).length, sample: tsc[0]!.errors.filter((e) => !baseline.tsc.errors.includes(e)).slice(0, 4) };
    r.tsgo = { ms: tsgo.map((x) => x.ms), newErrors: tsgo[0]!.errors.filter((e) => !baseline.tsc.errors.includes(e)).length };
    const cold: number[] = [];
    let coldText = "";
    for (let i = 0; i < RUNS; i++) {
      const c = core();
      const t = performance.now();
      const x = await c.run("lsp_diagnostics", { files: [FILE] }, { root: DIR });
      cold.push(ms(t));
      coldText = strip(x.text);
      await c.dispose();
    }
    r.groot_cold = { ms: cold, text: coldText.slice(0, 600) };
    const c = core();
    const warm: number[] = [];
    try {
      await c.run("lsp_diagnostics", { files: [FILE] }, { root: DIR });
      for (let i = 0; i < RUNS; i++) {
        writeFileSync(abs, `${text}\n// touch ${i}\n`);
        const t = performance.now();
        await c.run("lsp_diagnostics", { files: [FILE] }, { root: DIR });
        warm.push(ms(t));
      }
    } finally {
      await c.dispose();
    }
    r.groot_warm = { ms: warm };
  } finally {
    writeFileSync(abs, orig);
  }
  res[name] = r;
  console.error(name, JSON.stringify(r).slice(0, 400));
}
out.edits = res;
void execFileSync;
const medians = (o: any) => (o?.ms ? median(o.ms) : undefined);
out.medianMs = Object.fromEntries(Object.entries(res).map(([k, v]: [string, any]) => [k, { tsc: medians(v.tsc), tsgo: medians(v.tsgo), grootCold: medians(v.groot_cold), grootWarm: medians(v.groot_warm) }]));
writeFileSync(join(import.meta.dirname, "results", "s14-latency.json"), `${JSON.stringify(out, null, 1)}\n`);
console.error(JSON.stringify(out.medianMs, null, 1));
