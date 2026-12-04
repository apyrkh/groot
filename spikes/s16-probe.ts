// S16 part 3: adoption probe. Does a headless Claude Code agent reach for `groot` (a shell
// command, no MCP server) by itself, when it is on PATH and the project CLAUDE.md has a short block?
// Usage: bun run build && bun spikes/s16-probe.ts <work-dir> [repeats=3] [per-run-cap=0.30] [--delegate-only]
// Spends real money (sonnet). Arms: `groot` (wrapper on PATH + block) and `control` (neither).
// The wrapper lives in <work-dir>/bin, only on the PATH of the groot runs.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv } from "../bench/ab/arms.ts";
import { parseStream } from "../bench/ab/stream.ts";
import { taskById } from "../bench/ab/tasks.ts";
import { git, makeCopy } from "../bench/ab/workspace.ts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const DELEGATE_ONLY = process.argv.includes("--delegate-only");
const [WORK = "", REPEATS = "3", CAP = "0.30"] = args;
if (!WORK) throw new Error("usage: bun spikes/s16-probe.ts <work-dir> [repeats] [cap] [--delegate-only]");
const GROOT = join(import.meta.dirname, "..", "dist", "groot.js");
const BLOCK = join(import.meta.dirname, "s16", "agent-instructions-shell.md");
const OUT = join(import.meta.dirname, "results", DELEGATE_ONLY ? "s16-probe-delegate.json" : "s16-probe.json");
const DELEGATE = "Delegate this question to one subagent (the Agent tool) and report its answer. ";

mkdirSync(join(WORK, "bin"), { recursive: true });
writeFileSync(join(WORK, "no-mcp.json"), JSON.stringify({ mcpServers: {} }));
const wrapper = join(WORK, "bin", "groot");
writeFileSync(wrapper, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$S16_LOG"\nexec node "${GROOT}" "$@"\n`);
chmodSync(wrapper, 0o755);
if (spawnSync("sh", ["-c", "command -v groot"], { encoding: "utf8" }).stdout.trim())
  throw new Error("groot is on the base PATH: the control arm would see it");

type Json = Record<string, unknown>;
/** `groot` shell calls in the stream: main agent and subagents, by subcommand. */
function grootCalls(stream: string) {
  const main: string[] = [];
  const sub: string[] = [];
  for (const line of stream.split("\n")) {
    let e: Json;
    try {
      e = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    if (e.type !== "assistant") continue;
    const content = ((e.message as Json)?.content ?? []) as Json[];
    for (const c of content) {
      if (c.type !== "tool_use" || c.name !== "Bash") continue;
      const cmd = String((c.input as Json)?.command ?? "");
      for (const m of cmd.matchAll(/(?:^|[;&|(]\s*|\s)groot\s+(--help|[a-z]+)/g))
        (e.parent_tool_use_id ? sub : main).push(m[1] as string);
    }
  }
  return { main, sub };
}

interface Plan {
  task: string;
  arm: "groot" | "control";
  delegate: boolean;
}
const plans: Plan[] = [];
if (DELEGATE_ONLY) plans.push({ task: "hono-callers", arm: "groot", delegate: true });
else
  for (let i = 0; i < Number(REPEATS); i++)
    for (const task of ["hono-callers", "hono-rename"])
      for (const arm of (i % 2 ? ["control", "groot"] : ["groot", "control"]) as Plan["arm"][])
        plans.push({ task, arm, delegate: false });

const rows: Json[] = existsSync(OUT) ? ((JSON.parse(readFileSync(OUT, "utf8")) as Json).rows as Json[]) : [];
let n = 0;
for (const p of plans) {
  n++;
  const task = taskById(p.task);
  const ws = makeCopy("hono");
  const log = join(WORK, `run-${n}.groot.log`);
  rmSync(log, { force: true });
  try {
    if (p.arm === "groot") {
      copyFileSync(BLOCK, join(ws.dir, "CLAUDE.md"));
      git(ws.dir, ["add", "CLAUDE.md"]);
      git(ws.dir, ["commit", "-q", "-m", "instructions"]);
    }
    const env: Record<string, string> = {
      ...cleanEnv(process.env),
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      ENABLE_CLAUDEAI_MCP_SERVERS: "false",
      DISABLE_AUTOUPDATER: "1",
      S16_LOG: log,
    };
    if (p.arm === "groot") env.PATH = `${join(WORK, "bin")}:${env.PATH ?? ""}`;
    const deny = ["WebFetch", "WebSearch", ...(p.delegate ? [] : ["Agent", "Task"])];
    const claudeArgs = ["-p", (p.delegate ? DELEGATE : "") + task.prompt, "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", "sonnet", "--effort", "medium", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", join(WORK, "no-mcp.json"), "--disallowedTools", ...deny, "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "--max-budget-usd", CAP];
    const r = spawnSync("claude", claudeArgs, { cwd: ws.dir, env, encoding: "utf8", input: "", timeout: 900_000, maxBuffer: 256 * 1024 * 1024 });
    writeFileSync(join(WORK, `run-${n}-${p.task}-${p.arm}.jsonl`), r.stdout);
    const m = parseStream(r.stdout);
    const check = task.check(ws.dir, m.finalText);
    const calls = grootCalls(r.stdout);
    const wrapped = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
    const row = {
      task: p.task,
      arm: p.arm,
      delegate: p.delegate,
      pass: check.pass,
      reason: check.reason.slice(0, 200),
      grootMain: calls.main,
      grootSub: calls.sub,
      grootWrapperCalls: wrapped,
      turns: m.turns,
      toolCalls: m.toolCalls,
      calls: m.calls,
      subCalls: m.subCalls,
      costUsd: Number(m.costUsd.toFixed(3)),
      usage: m.usage,
      durationS: Math.round(m.durationMs / 1000),
      stop: m.stop,
    };
    rows.push(row);
    console.error(JSON.stringify(row));
    writeFileSync(OUT, `${JSON.stringify({ date: new Date().toISOString(), claude: m.start?.version, model: "sonnet", effort: "medium", rows }, null, 1)}\n`);
  } finally {
    rmSync(ws.base, { recursive: true, force: true });
  }
}
console.error("total cost", rows.reduce((a, r) => a + (r.costUsd as number), 0).toFixed(2));
