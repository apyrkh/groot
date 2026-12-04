// S13: how the agents used the map in the codemap A/B campaign. Reads bench/ab/runs/codemap/*/stream.jsonl
// and prints, per task and arm: medians and the first tool of each run, Read calls, code_map calls.
// Usage: bun spikes/s13/ab-usage.ts > spikes/results/s13-ab-usage.json
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const runs = join(import.meta.dirname, "../../bench/ab/runs/codemap");
const med = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};
const out: Record<string, unknown>[] = [];
const cells = new Map<string, Record<string, number | string | boolean>[]>();
for (const id of readdirSync(runs)) {
  const f = join(runs, id, "stream.jsonl");
  const rec = join(runs, id, "record.json");
  if (!existsSync(f) || !existsSync(rec)) continue;
  const r = JSON.parse(readFileSync(rec, "utf8"));
  if (!r.valid) continue;
  const tools: string[] = [];
  const mapArgs: string[] = [];
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.type !== "assistant" || e.parent_tool_use_id) continue;
    for (const c of e.message?.content ?? []) {
      if (c.type !== "tool_use") continue;
      const name = String(c.name).replace(/^mcp__groot__/, "groot:");
      tools.push(name);
      if (name === "groot:code_map") mapArgs.push(`${c.input?.path ?? ""}${c.input?.budget ? ` @${c.input.budget}` : ""}`);
    }
  }
  const row = {
    first: tools[0] ?? "",
    mapFirst: tools[0] === "groot:code_map",
    mapCalls: tools.filter((t) => t === "groot:code_map").length,
    reads: tools.filter((t) => t === "Read").length,
    grootCalls: tools.filter((t) => t.startsWith("groot:") && t !== "groot:code_map").length,
    bash: tools.filter((t) => t === "Bash").length,
    mapPaths: mapArgs.join(" | "),
    pass: r.pass,
  };
  const key = `${r.task} ${r.arm}`;
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key)?.push(row);
}
for (const [key, rows] of [...cells].sort()) {
  const [task, arm] = key.split(" ");
  out.push({
    task,
    arm,
    n: rows.length,
    mapFirst: rows.filter((r) => r.mapFirst).length,
    runsWithMap: rows.filter((r) => (r.mapCalls as number) > 0).length,
    medianReads: med(rows.map((r) => r.reads as number)),
    medianBash: med(rows.map((r) => r.bash as number)),
    medianOtherGroot: med(rows.map((r) => r.grootCalls as number)),
    firstTools: rows.map((r) => r.first),
    mapPaths: rows.map((r) => r.mapPaths).filter(Boolean),
  });
}
console.log(JSON.stringify(out, null, 1));
