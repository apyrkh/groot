// Warm latency per tool through the built CLI (JSON-RPC over stdio).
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

interface Case {
  tool: string;
  args: object;
  /** Row name when a tool has two cases. */
  label?: string;
}
interface Row {
  repo: string;
  tool: string;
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
    for (const k of cases) {
      await c.call(k.tool, k.args); // warm-up call (cold start + readiness); throws on failure
      const ts: number[] = [];
      for (let i = 0; i < runs; i++) {
        const t = performance.now();
        await c.call(k.tool, k.args);
        ts.push(performance.now() - t);
      }
      rows.push({
        repo,
        tool: k.label ?? k.tool,
        p50: Math.round(pct(ts, 50)),
        p95: Math.round(pct(ts, 95)),
        max: Math.round(Math.max(...ts)),
      });
    }
  } finally {
    c.close();
  }
}

const common = (file: string, line: number, symbol: string) => ({ file, line, symbol });
await measure("single", copyFixture("single"), [
  { tool: "lsp_definition", args: common("src/index.ts", 3, "add") },
  { tool: "lsp_hover", args: common("src/index.ts", 3, "add") },
  { tool: "lsp_references", args: common("src/math.ts", 1, "add") },
  { tool: "lsp_diagnostics", args: { files: ["src/index.ts", "src/math.ts"] } },
  {
    tool: "lsp_rename",
    args: { ...common("src/math.ts", 1, "add"), newName: "plus", dryRun: true },
  },
]);
await measure("monorepo", copyFixture("monorepo"), [
  { tool: "lsp_definition", args: common("packages/app-a/src/index.ts", 3, "computeTotal") },
  { tool: "lsp_hover", args: common("packages/app-a/src/index.ts", 3, "computeTotal") },
  { tool: "lsp_references", args: common("packages/core/src/index.ts", 1, "computeTotal") },
  {
    tool: "lsp_diagnostics",
    args: { files: ["packages/app-a/src/index.ts", "packages/core/src/index.ts"] },
  },
  {
    tool: "lsp_rename",
    args: {
      ...common("packages/core/src/index.ts", 1, "computeTotal"),
      newName: "sumItems",
      dryRun: true,
    },
  },
]);
if (existsSync(join(honoDir, "node_modules"))) {
  await measure("hono", honoDir, [
    { tool: "lsp_definition", args: common("src/hono-base.ts", 469, "compose") },
    { tool: "lsp_hover", args: common("src/hono-base.ts", 469, "compose") },
    { tool: "lsp_references", args: common("src/http-exception.ts", 46, "HTTPException") },
    { tool: "symbol_brief", args: common("src/http-exception.ts", 46, "HTTPException") },
    { tool: "lsp_diagnostics", args: { files: ["src/hono-base.ts", "src/utils/url.ts"] } },
    {
      tool: "lsp_rename",
      args: { ...common("src/utils/url.ts", 187, "mergePath"), newName: "joinPath", dryRun: true },
    },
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
  const use = common(core, 933, "augment_usage_errors");
  await measure(
    "click",
    clickDir,
    [
      { tool: "lsp_definition", args: use },
      {
        tool: "lsp_definition",
        args: { ...common(exc, 35, "ClickException"), kind: "implementation" },
      },
      { tool: "lsp_hover", args: use },
      { tool: "lsp_references", args: common(exc, 35, "ClickException") },
      // 195 refs in 22 files: a page of 100 with enclosing names.
      {
        tool: "lsp_references",
        args: common(core, 236, "Context"),
        label: "lsp_references (Context)",
      },
      { tool: "lsp_diagnostics", args: { files: [exc, "src/click/parser.py"] } },
      {
        tool: "lsp_rename",
        args: { ...common(exc, 35, "ClickException"), newName: "ClickError", dryRun: true },
      },
      { tool: "outline", args: { file: core } },
      { tool: "symbol_brief", args: common(exc, 35, "ClickException") },
      { tool: "lsp_workspace_symbol", args: { query: "BadParameter" } },
    ],
    pyEnv,
  );
}

// The server runs on the `node` binary that startClient spawns, not on this script's runtime.
const serverNode = execFileSync("node", ["--version"], { encoding: "utf8" }).trim();
writeFileSync(
  join(repoRoot, "bench/results/latency.json"),
  `${JSON.stringify({ runs, node: serverNode, rows }, null, 2)}\n`,
);
console.log("| repo | tool | p50 ms | p95 ms | max ms |\n|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.repo} | ${r.tool} | ${r.p50} | ${r.p95} | ${r.max} |`);
