// Pure: aggregates A/B run records per task and arm, renders the two baseline tables, and scans
// committed output for private data. Invalid runs are left out of every number.
import { ALL_ARMS, type Arm, type StopReason, type Usage } from "./stream";

export interface RunRecord {
  id: string;
  task: string;
  arm: Arm;
  repeat: number;
  model: string;
  effort: string;
  version: string;
  /** False when the start event did not match the arm: such a run counts nowhere. */
  valid: boolean;
  invalidReasons: string[];
  pass: boolean;
  checkReason: string;
  stop: StopReason;
  stopDetail: string;
  turns: number;
  toolCalls: number;
  costUsd: number;
  usage: Usage;
  wallMs: number;
  calls: Record<string, number>;
  subCalls: Record<string, number>;
  permissionDenials: number;
  traces: { bodyTrue: number; readAfterNav: number; referencePages: number };
}

export interface Spread {
  median: number;
  min: number;
  max: number;
}

export interface ArmStats {
  task: string;
  arm: Arm;
  n: number;
  pass: number;
  costUsd: Spread;
  turns: Spread;
  toolCalls: Spread;
  /** Input + cache write + cache read tokens. */
  inputTokens: Spread;
  outputTokens: Spread;
  wallSec: Spread;
  /** Summed tool calls by key (main agent and subagents). */
  toolMix: Record<string, number>;
  stops: Partial<Record<StopReason, number>>;
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

export const spread = (xs: number[]): Spread => ({
  median: median(xs),
  min: xs.length ? Math.min(...xs) : 0,
  max: xs.length ? Math.max(...xs) : 0,
});

export function aggregate(runs: RunRecord[]): ArmStats[] {
  const valid = runs.filter((r) => r.valid);
  const tasks = [...new Set(valid.map((r) => r.task))];
  const out: ArmStats[] = [];
  for (const task of tasks) {
    for (const arm of ALL_ARMS) {
      const rs = valid.filter((r) => r.task === task && r.arm === arm);
      if (rs.length === 0) continue;
      const toolMix: Record<string, number> = {};
      const stops: Partial<Record<StopReason, number>> = {};
      for (const r of rs) {
        for (const src of [r.calls, r.subCalls]) {
          for (const [k, v] of Object.entries(src)) toolMix[k] = (toolMix[k] ?? 0) + v;
        }
        stops[r.stop] = (stops[r.stop] ?? 0) + 1;
      }
      out.push({
        task,
        arm,
        n: rs.length,
        pass: rs.filter((r) => r.pass).length,
        costUsd: spread(rs.map((r) => r.costUsd)),
        turns: spread(rs.map((r) => r.turns)),
        toolCalls: spread(rs.map((r) => r.toolCalls)),
        inputTokens: spread(rs.map((r) => r.usage.input + r.usage.cacheWrite + r.usage.cacheRead)),
        outputTokens: spread(rs.map((r) => r.usage.output)),
        wallSec: spread(rs.map((r) => r.wallMs / 1000)),
        toolMix,
        stops,
      });
    }
  }
  return out;
}

const fmt = (s: Spread, digits: number, n: number): string => {
  const f = (x: number) =>
    digits === 0 ? Math.round(x).toLocaleString("en-US") : x.toFixed(digits);
  return n > 1 && s.min !== s.max ? `${f(s.median)} (${f(s.min)}-${f(s.max)})` : f(s.median);
};

const sumKeys = (mix: Record<string, number>, pred: (k: string) => boolean) =>
  Object.entries(mix).reduce((n, [k, v]) => n + (pred(k) ? v : 0), 0);

/** One markdown table for one baseline: the baseline arm and its `+groot` and `+groot+instr` arms, per task. */
export function baselineTable(stats: ArmStats[], base: "plain" | "rich"): string {
  const arms: Arm[] = [base, `${base}+groot`, `${base}+groot+instr`];
  const head =
    "| task | arm | pass | $ | turns | tool calls | input+cache tokens | output tokens | wall s | groot / rg / grep / Read calls |\n" +
    "|---|---|---|---|---|---|---|---|---|---|";
  const rows = stats
    .filter((s) => arms.includes(s.arm))
    .map((s) => {
      const mix = [
        sumKeys(s.toolMix, (k) => k.startsWith("groot:")),
        sumKeys(s.toolMix, (k) => k === "Bash:rg"),
        sumKeys(s.toolMix, (k) => k === "Bash:grep"),
        sumKeys(s.toolMix, (k) => k === "Read"),
      ].join(" / ");
      return `| ${s.task} | ${s.arm} | ${s.pass}/${s.n} | ${fmt(s.costUsd, 2, s.n)} | ${fmt(s.turns, 0, s.n)} | ${fmt(s.toolCalls, 0, s.n)} | ${fmt(s.inputTokens, 0, s.n)} | ${fmt(s.outputTokens, 0, s.n)} | ${fmt(s.wallSec, 0, s.n)} | ${mix} |`;
    });
  return [head, ...rows].join("\n");
}

/** Per task, the runs that called at least one groot tool, and which tools (all valid runs given). */
export function useRateTable(runs: RunRecord[]): string {
  const head = "| task | runs using groot | groot tools (calls) |\n|---|---|---|";
  const tasks = [...new Set(runs.filter((r) => r.valid).map((r) => r.task))];
  const rows = tasks.map((task) => {
    const rs = runs.filter((r) => r.valid && r.task === task);
    const mix: Record<string, number> = {};
    let used = 0;
    for (const r of rs) {
      // Entries, not a spread: the same tool may appear in both maps.
      const n = [...Object.entries(r.calls), ...Object.entries(r.subCalls)].filter(([k]) =>
        k.startsWith("groot:"),
      );
      if (n.length > 0) used++;
      for (const [k, v] of n) mix[k] = (mix[k] ?? 0) + v;
    }
    const tools = Object.entries(mix)
      .map(([k, v]) => `${k.slice(6)} ${v}`)
      .join(", ");
    return `| ${task} | ${used}/${rs.length} | ${tools || "-"} |`;
  });
  return [head, ...rows].join("\n");
}

/** The needles found in `text` (home path, user names, temp folders): empty means clean. */
export function privacyScan(text: string, needles: string[]): string[] {
  return [...new Set(needles.filter((n) => n.trim().length >= 3 && text.includes(n)))];
}
