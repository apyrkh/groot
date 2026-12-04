// S14 part b: one A/B task (mergePath signature change) with and without an after-edit tsc hook.
// Usage: bun spikes/s14-ab.ts <hono-copy-dir> <work-dir> [repeats=3] [per-run-cap=0.45]
// Spends real money (sonnet). Each run uses a fresh copy of <hono-copy-dir> in <work-dir>.
// The agent has no groot tools (no MCP servers): it edits with Edit and checks with Bash.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync as sp } from "node:child_process";
import { parseStream } from "../bench/ab/stream.ts";

const [SRC = "", WORK = "", REPEATS = "3", CAP = "0.45"] = process.argv.slice(2);
if (!SRC || !WORK) throw new Error("usage: bun spikes/s14-ab.ts <hono-copy> <work-dir> [repeats] [cap]");
const HOOK = join(import.meta.dirname, "s14", "hook-tsc.mjs");
const PROMPT = "Change `mergePath` in `src/utils/url.ts` so that it takes its paths as one array argument, `mergePath(paths: string[])`, instead of separate arguments. Update every caller, including tests. Keep behavior.";
/** Pass: the project type-checks (spec config, includes tests) and the three related test files pass. */
function checkTask(dir: string): { pass: boolean; reason: string } {
  const tsc = sp("node_modules/.bin/tsc", ["--noEmit", "-p", "tsconfig.spec.json"], { cwd: dir, encoding: "utf8" });
  if (tsc.status !== 0) return { pass: false, reason: `tsc: ${tsc.stdout.split("\n").filter((l) => /error TS/.test(l)).length} errors` };
  const vt = sp("node_modules/.bin/vitest", ["run", "src/utils/url.test.ts", "src/hono.test.ts", "src/client/utils.test.ts"], { cwd: dir, encoding: "utf8" });
  return vt.status === 0 ? { pass: true, reason: "ok" } : { pass: false, reason: "vitest failed" };
}
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k)));
Object.assign(env, { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ENABLE_CLAUDEAI_MCP_SERVERS: "false", DISABLE_AUTOUPDATER: "1", S14_TSCONFIG: "tsconfig.spec.json" });
const NO_SED = process.env.S14_NO_SED === "1"; // forces edits through Edit/Write (no sed-style rewrites)
const OUT = NO_SED ? "s14-ab-edit-forced.json" : "s14-ab-unforced.json";
mkdirSync(WORK, { recursive: true });
writeFileSync(join(WORK, "no-mcp.json"), JSON.stringify({ mcpServers: {} }));

const rows: Record<string, unknown>[] = [];
for (let i = 1; i <= Number(REPEATS); i++) {
  for (const arm of i % 2 ? ["control", "hook"] : ["hook", "control"]) {
    const dir = join(WORK, `${arm}-${i}`);
    rmSync(dir, { recursive: true, force: true });
    spawnSync("cp", ["-cR", SRC, dir]);
    const log = join(WORK, `${arm}-${i}.hook.log`);
    if (arm === "hook") {
      mkdirSync(join(dir, ".claude"), { recursive: true });
      const hook = { type: "command", command: `node ${HOOK}`, timeout: 60 };
      writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify({ hooks: { PostToolUse: [{ matcher: "Write|Edit|MultiEdit", hooks: [hook] }] } }));
    }
    const args = ["-p", PROMPT, "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", "sonnet", "--effort", "medium", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", join(WORK, "no-mcp.json"), "--disallowedTools", "WebFetch", "WebSearch", ...(NO_SED ? ["Bash(sed:*)", "Bash(perl:*)", "Bash(awk:*)", "Bash(python3:*)", "Bash(node:*)"] : []), "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "--max-budget-usd", CAP];
    const r = spawnSync("claude", args, { cwd: dir, env: { ...env, S14_LOG: log }, encoding: "utf8", input: "", timeout: 900_000, maxBuffer: 256 * 1024 * 1024 });
    const m = parseStream(r.stdout);
    writeFileSync(join(WORK, `${arm}-${i}.jsonl`), r.stdout);
    const check = checkTask(dir);
    const shell = Object.entries(m.calls).filter(([k]) => k.startsWith("Bash")).reduce((a, [, n]) => a + n, 0);
    const bashTsc = (r.stdout.match(/"command":"[^"]*(tsc|tsgo)[^"]*"/g) ?? []).length;
    let hookRuns: Record<string, number>[] = [];
    try { hookRuns = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch {}
    const row = { arm, run: i, pass: check.pass, reason: check.reason, turns: m.turns, toolCalls: m.toolCalls, calls: m.calls, bashTscCalls: bashTsc, shell, costUsd: Number(m.costUsd.toFixed(3)), usage: m.usage, durationS: Math.round(m.durationMs / 1000), stop: m.stop, hookRuns: hookRuns.length, hookRunsWithErrors: hookRuns.filter((h) => h.errors! > 0).length, hookMs: hookRuns.map((h) => h.ms), hookErrors: hookRuns.map((h) => h.errors) };
    rows.push(row);
    console.error(JSON.stringify(row));
    writeFileSync(join(import.meta.dirname, "results", OUT), `${JSON.stringify({ date: new Date().toISOString(), task: "hono-mergepath-array", model: "sonnet", noSed: NO_SED, effort: "medium", rows }, null, 1)}\n`);
    rmSync(dir, { recursive: true, force: true });
  }
}
console.error("total cost", rows.reduce((a, r) => a + (r.costUsd as number), 0).toFixed(2));
