// Warm latency per command through the MCP `groot` tool of the built CLI (JSON-RPC over stdio).
// Usage: bun run build && bun bench/latency.ts [runs=20]   (writes bench/results/latency.json)
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyFixture, repoRoot, startClient } from "./client";

const runs = Number(process.argv[2] ?? 20);
const honoDir = join(repoRoot, "spikes/.cache/hono");
const clickDir = join(repoRoot, "spikes/.cache/click");
const pyEnv = {
  GROOT_PY_SERVER_PATH:
    process.env.GROOT_PY_SERVER_PATH ?? join(repoRoot, "node_modules/.bin/basedpyright-langserver"),
};

/** One row: a command line sent to the MCP `groot` tool. */
type Case = string;
interface Row {
  repo: string;
  /** The command line. */
  command: string;
  p50: number;
  p95: number;
  max: number;
}
const rows: Row[] = [];

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number;
};

async function measure(repo: string, cwd: string, cases: Case[], env: Record<string, string> = {}) {
  const c = await startClient(cwd, "node", env);
  try {
    for (const command of cases) {
      const first = await c.call("groot", { command }); // warm-up call (cold start + readiness); throws on failure
      // A list of several matches is not the answer of the command: such a row would time the list.
      if (/^(?:at least )?\d+ match(?:es)? for /.test(first))
        throw new Error(`"${command}" lists several matches; give a place`);
      const ts: number[] = [];
      for (let i = 0; i < runs; i++) {
        const t = performance.now();
        await c.call("groot", { command });
        ts.push(performance.now() - t);
      }
      rows.push({
        repo,
        command,
        p50: Math.round(pct(ts, 50)),
        p95: Math.round(pct(ts, 95)),
        max: Math.round(Math.max(...ts)),
      });
    }
  } finally {
    c.close();
  }
}

// A name alone is resolved first (a symbol search), then answered: both are in the time. A
// place after the name (`<file>:<line>`) skips the search, as after a list of several matches.
await measure("single", copyFixture("single"), [
  "def add src/index.ts:3 --no-body",
  "hover add src/index.ts:3",
  "refs add",
  "refs add src/math.ts:1",
  "check src/index.ts src/math.ts",
  "rename add plus src/math.ts:1 --dry-run",
]);
await measure("monorepo", copyFixture("monorepo"), [
  "def computeTotal packages/app-a/src/index.ts:3 --no-body",
  "hover computeTotal packages/app-a/src/index.ts:3",
  "refs computeTotal",
  "refs computeTotal packages/core/src/index.ts:1",
  "check packages/app-a/src/index.ts packages/core/src/index.ts",
  "rename computeTotal sumItems --dry-run",
]);
if (existsSync(join(honoDir, "node_modules"))) {
  await measure("hono", honoDir, [
    "def compose src/hono-base.ts:469 --no-body",
    "def compose src/hono-base.ts:469",
    "hover compose src/hono-base.ts:469",
    "refs HTTPException",
    "refs HTTPException src/http-exception.ts:46",
    "brief HTTPException",
    "brief HTTPException src/http-exception.ts:46",
    "outline src/hono-base.ts",
    "symbols HTTPException",
    "at src/hono-base.ts:469 --no-body",
    "grep -F mergePath src --limit 20",
    "check src/hono-base.ts src/utils/url.ts",
    "rename mergePath joinPath src/utils/url.ts:187 --dry-run",
  ]);
}

// Same pinned commit as bench/tokens.ts: the positions below are lines of that commit.
const CLICK_SHA = "08b803cf32ceb2ae6a772c62d5da42757a897d44";
if (existsSync(join(clickDir, "pyproject.toml"))) {
  const head = execFileSync("git", ["-C", clickDir, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (head !== CLICK_SHA) throw new Error(`click clone is at ${head}, expected ${CLICK_SHA}`);
  const exc = "src/click/exceptions.py";
  const core = "src/click/core.py";
  await measure(
    "click",
    clickDir,
    [
      `def augment_usage_errors ${core}:933 --no-body`,
      `impl ClickException ${exc}:35`,
      `hover augment_usage_errors ${core}:933`,
      "refs ClickException",
      `refs ClickException ${exc}:35`,
      // 195 refs in 22 files: a page of 100 with enclosing names.
      `refs Context ${core}:236`,
      `check ${exc} src/click/parser.py`,
      `rename ClickException ClickError ${exc}:35 --dry-run`,
      `outline ${core}`,
      `brief ClickException ${exc}:35`,
      "symbols BadParameter",
    ],
    pyEnv,
  );
}

// The server runs on the `node` binary that startClient spawns, not on this script's runtime.
const serverNode = execFileSync("node", ["--version"], { encoding: "utf8" }).trim();
writeFileSync(
  join(repoRoot, "bench/results/latency.json"),
  `${JSON.stringify({ api: "command API: each row is a command line sent to the MCP tool `groot`", runs, node: serverNode, rows }, null, 2)}\n`,
);
console.log("| repo | command | p50 ms | p95 ms | max ms |\n|---|---|---|---|---|");
for (const r of rows)
  console.log(`| ${r.repo} | \`${r.command}\` | ${r.p50} | ${r.p95} | ${r.max} |`);
