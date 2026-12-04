// Cold latency of each `groot` shell command on one repo: a new process per call, medians only.
// Usage: bun run build && GROOT_BENCH_REPO=<repo> bun bench/shell-speed.ts [runs=5]
// The output holds numbers only (no names or paths), so it can go into public docs.
// It writes nothing: rename and mv run with --dry-run.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { repoRoot } from "./client";

const repo = process.env.GROOT_BENCH_REPO;
if (!repo) {
  console.error("set GROOT_BENCH_REPO to the repo to measure");
  process.exit(1);
}
const runs = Number(process.argv[2] ?? 5);
const groot = join(repoRoot, "dist/groot.js");

const TS_FILE = /\.(c|m)?(t|j)sx?$/;
const SKIP = /(^|\/)(test|tests|__tests__|node_modules|dist|build)\/|\.(test|spec|d)\.[^/]+$/;

function call(args: string[]): { ms: number; code: number | null; out: string } {
  const start = performance.now();
  const res = spawnSync("node", [groot, ...args], {
    cwd: repo,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, GROOT_LOG: "" },
  });
  return { ms: performance.now() - start, code: res.status, out: res.stdout };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

const files = spawnSync("git", ["ls-files"], { cwd: repo, encoding: "utf8" })
  .stdout.split("\n")
  .filter((f) => TS_FILE.test(f));
const sources = files.filter((f) => !SKIP.test(f));

// Targets, picked without printing them: the first source file whose outline has a top-level
// function or class whose name resolves to one match.
let file: string | undefined;
let name: string | undefined;
for (const f of sources.slice(0, 40)) {
  const outline = call(["outline", f, "--depth", "1"]);
  if (outline.code !== 0) continue;
  for (const m of outline.out.matchAll(/^\s*\d+\s+(?:export\s+)?(?:function|class)\s+([\w$]+)/gm)) {
    const n = m[1] as string;
    if (call(["refs", n]).code === 0) {
      file = f;
      name = n;
      break;
    }
  }
  if (name) break;
}
if (!file || !name) {
  console.error("found no source file with a top-level function or class of one match");
  process.exit(1);
}

// A file that `mv` does not refuse (tsgo may return an edit under node_modules, which is refused);
// else the first one, and the row shows exit 1 (a refusal after the same server work).
const movedPath = (f: string) => f.replace(/(\.[^./]+)$/, ".moved$1");
const movable =
  sources.slice(0, 10).find((f) => call(["mv", f, movedPath(f), "--dry-run"]).code === 0) ?? file;

const cases: [string, string[]][] = [
  ["--help (no server)", ["--help"]],
  ["outline", ["outline", file]],
  ["symbols", ["symbols", name]],
  ["refs", ["refs", name]],
  ["def", ["def", name]],
  ["rename --dry-run", ["rename", name, `${name}Renamed`, "--dry-run"]],
  ["mv --dry-run", ["mv", movable, movedPath(movable), "--dry-run"]],
];

console.log(`files: ${files.length} TS/JS files in git, ${sources.length} outside tests`);
console.log(`runs: ${runs} per command, a new process each; median seconds and exit codes`);
for (const [label, args] of cases) {
  const results = Array.from({ length: runs }, () => call(args));
  const codes = [...new Set(results.map((r) => r.code))].join(",");
  const s = (median(results.map((r) => r.ms)) / 1000).toFixed(2);
  console.log(`${label.padEnd(20)} ${s} s  (exit ${codes})`);
}
