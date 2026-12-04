// S18: per-arm sums and the verdict by the rule fixed before the runs.
// Rule: build `groot map` only if the map arm calls it on its own in at least 6 of 9 runs AND
// listing/skimming output or total tool output drops by 20% or more against the groot arm, with no
// lower checklist score. Usage: bun spikes/s18-summary.ts [grades.json]
// grades.json (optional): { "<task>-<arm>-<rep>": score, ... } after blind grading.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Row = Record<string, unknown> & { task: string; arm: string; rep: number };
const OUT = join(import.meta.dirname, "results", "s18-probe.json");
const rows = (JSON.parse(readFileSync(OUT, "utf8")) as { rows: Row[] }).rows;
const gradesPath = process.argv[2];
const grades: Record<string, number> = gradesPath && existsSync(gradesPath) ? JSON.parse(readFileSync(gradesPath, "utf8")) : {};

const n = (r: Row, k: string) => Number(r[k] ?? 0);
const orient = (r: Row) => n(r, "anyTokens") + n(r, "mapTokens");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

const arms: Record<string, unknown> = {};
for (const arm of ["plain", "groot", "map"]) {
  const rs = rows.filter((r) => r.arm === arm);
  const g = rs.map((r) => grades[`${r.task}-${r.arm}-${r.rep}`]).filter((x): x is number => x !== undefined);
  arms[arm] = {
    runs: rs.length,
    mapCalledRuns: rs.filter((r) => n(r, "mapTokens") > 0 || ((r.mapAt as number[]) ?? []).length > 0).length,
    mapFirstMoveRuns: rs.filter((r) => ((r.mapAt as number[]) ?? []).includes(0)).length,
    listCalls: sum(rs.map((r) => n(r, "listCalls"))),
    orientCalls: sum(rs.map((r) => n(r, "anyCalls") + ((r.mapAt as number[]) ?? []).length)),
    orientTokens: sum(rs.map(orient)),
    toolOutputTokens: sum(rs.map((r) => n(r, "toolOutputTokens"))),
    turnsMedian: median(rs.map((r) => n(r, "turns"))),
    toolCalls: sum(rs.map((r) => n(r, "toolCalls"))),
    costUsd: Number(sum(rs.map((r) => n(r, "costUsd"))).toFixed(3)),
    score: g.length ? sum(g) : null,
    perTask: Object.fromEntries(
      ["A", "B", "C"].map((t) => {
        const ts = rs.filter((r) => r.task === t);
        return [t, { orientTokens: ts.map(orient), toolOutputTokens: ts.map((r) => n(r, "toolOutputTokens")), turns: ts.map((r) => n(r, "turns")), toolCalls: ts.map((r) => n(r, "toolCalls")), costUsd: ts.map((r) => n(r, "costUsd")), scores: ts.map((r) => grades[`${r.task}-${r.arm}-${r.rep}`] ?? null) }];
      }),
    ),
  };
}
const m = arms.map as Record<string, number>;
const g = arms.groot as Record<string, number>;
const drop = (a: number, b: number) => (b > 0 ? Math.round((100 * (b - a)) / b) : 0);
const verdict = {
  calledRuns: `${m.mapCalledRuns} of ${m.runs}`,
  orientDropPct: drop(m.orientTokens, g.orientTokens),
  totalDropPct: drop(m.toolOutputTokens, g.toolOutputTokens),
  scoreMap: m.score,
  scoreGroot: g.score,
};
const build = m.mapCalledRuns >= 6 && (verdict.orientDropPct >= 20 || verdict.totalDropPct >= 20) && m.score !== null && g.score !== null && m.score >= g.score;
const out = { arms, verdict: { ...verdict, build } };
writeFileSync(join(import.meta.dirname, "results", "s18-summary.json"), `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out, null, 1));
