// `groot grep` against `rg -n` on one repo: cold latency (a new process per call, medians),
// output tokens, and the peak memory of the process tree (groot and its language server).
// Usage: bun run build && GROOT_BENCH_REPO=<repo> bun bench/grep-speed.ts <pattern> … [--runs=5]
// The output holds numbers only (no paths or source text), so it can go into public docs.
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { encode } from "gpt-tokenizer";
import { repoRoot } from "./client";

const repo = process.env.GROOT_BENCH_REPO;
if (!repo) {
  console.error("set GROOT_BENCH_REPO to the repo to measure");
  process.exit(1);
}
const args = process.argv.slice(2);
const runs = Number(args.find((a) => a.startsWith("--runs="))?.slice(7) ?? 5);
const patterns = args.filter((a) => !a.startsWith("--"));
const groot = join(repoRoot, "dist/groot.js");
/** Lines around each hit in the `rg -n` + `sed -n` baseline. */
const WINDOW = 60;
/** Hits read in that baseline. */
const READS = 5;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

function timed(cmd: string, argv: string[]): { ms: number; out: string } {
  const start = performance.now();
  const res = spawnSync(cmd, argv, {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 1024,
    env: { ...process.env, GROOT_LOG: "" },
  });
  return { ms: performance.now() - start, out: res.stdout };
}

/** Sum of RSS (KB) of `pid` and its descendants, from one `ps` listing. */
function treeRssKb(pid: number): number {
  const rows = spawnSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" })
    .stdout.trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number, number]);
  const kids = new Map<number, number[]>();
  for (const [p, pp] of rows) kids.set(pp, [...(kids.get(pp) ?? []), p]);
  const rss = new Map(rows.map(([p, , r]) => [p, r]));
  let sum = 0;
  const todo = [pid];
  while (todo.length > 0) {
    const p = todo.pop() as number;
    sum += rss.get(p) ?? 0;
    todo.push(...(kids.get(p) ?? []));
  }
  return sum;
}

/** Peak RSS of the process tree of one `groot grep` call, sampled every 25 ms. */
async function peakMb(pattern: string): Promise<number> {
  const child = spawn("node", [groot, "grep", pattern], {
    cwd: repo,
    stdio: "ignore",
    env: { ...process.env, GROOT_LOG: "" },
  });
  let peak = 0;
  const timer = setInterval(() => {
    if (child.pid) peak = Math.max(peak, treeRssKb(child.pid));
  }, 25);
  await new Promise((r) => child.on("exit", r));
  clearInterval(timer);
  return Math.round(peak / 1024);
}

for (const pattern of patterns) {
  const g: number[] = [];
  const r: number[] = [];
  let gOut = "";
  let rOut = "";
  for (let i = 0; i < runs; i++) {
    const a = timed("node", [groot, "grep", pattern]);
    g.push(a.ms);
    gOut = a.out;
    const b = timed("rg", ["-n", pattern]);
    r.push(b.ms);
    rOut = b.out;
  }
  // The baseline read: `sed -n` of a 60-line window around each of the first 5 hits.
  let reads = "";
  for (const line of rOut.split("\n").slice(0, READS)) {
    const m = /^(.*?):(\d+):/.exec(line);
    if (!m) continue;
    const at = Number(m[2]);
    const from = Math.max(1, at - WINDOW / 2);
    reads += timed("sed", ["-n", `${from},${from + WINDOW - 1}p`, m[1] as string]).out;
  }
  const hits = rOut.split("\n").filter((l) => l !== "").length;
  console.log(
    JSON.stringify({
      rgHits: hits,
      grootMs: Math.round(median(g)),
      rgMs: Math.round(median(r)),
      grootTokens: encode(gOut).length,
      rgTokens: encode(rOut).length,
      // Like for like in size: the first 50 lines of `rg -n` (tests included, no structure).
      rgHead50Tokens: encode(rOut.split("\n").slice(0, 50).join("\n")).length,
      rgPlusReadsTokens: encode(rOut).length + encode(reads).length,
      peakMb: await peakMb(pattern),
    }),
  );
}
