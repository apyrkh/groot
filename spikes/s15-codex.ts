// S15: one A/B task in Codex CLI, with and without groot (local build), fresh copy per run.
// Usage: bun spikes/s15-codex.ts <task-id> [repeats=3] [out-name]
// Spends the user's Codex quota. Stops at once on a rate-limit or quota error.
// Config: --ignore-user-config (no user MCP servers, plugins or AGENTS.md; auth still works).
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { instructionsPath, makeCopy, cleanup, git, checkClone } from "../bench/ab/workspace.ts";
import { taskById } from "../bench/ab/tasks.ts";

const [TASK = "hono-rename", REPEATS = "3", OUT = `s15-${TASK}`] = process.argv.slice(2);
const CLI = join(import.meta.dirname, "..", "dist", "cli.js");
const TIMEOUT_MS = 600_000;
const task = taskById(TASK);
checkClone(task.repo);

const TOOLS = ["rg", "grep", "sed", "find", "fd", "cat", "ls", "head", "tail", "nl", "awk", "perl", "xargs", "git", "node", "npx", "tsc", "vitest", "bun", "npm", "python3", "wc", "apply_patch"];
const LIMIT = /usage limit|rate.?limit|quota|too many requests|\b429\b/i;

interface Ev { type: string; item?: Record<string, unknown>; usage?: Record<string, number> }

function shellTools(cmd: string): string[] {
  const inner = cmd.replace(/^\S*\b(?:zsh|bash|sh)\s+-\w*c\s+/, "").replace(/^["']|["']$/g, "");
  const found = new Set<string>();
  for (const part of inner.split(/\|\||&&|[|;\n(]/)) {
    const w = part.trim().replace(/^(?:\w+=\S+\s+)*/, "").split(/\s+/)[0]?.replace(/^.*\//, "") ?? "";
    if (TOOLS.includes(w)) found.add(w);
    if (/\bxargs\s+(\w+)/.test(part)) found.add(RegExp.$1);
  }
  return [...found];
}

async function run(arm: "plain" | "groot", i: number) {
  const ws = makeCopy(task.repo);
  try {
    task.setup?.(ws.dir);
    if (arm === "groot") {
      copyFileSync(instructionsPath, join(ws.dir, "AGENTS.md"));
      git(ws.dir, ["add", "AGENTS.md"]);
      git(ws.dir, ["commit", "-q", "-m", "add agent instructions"]);
    }
    const args = ["exec", "--json", "--ephemeral", "--ignore-user-config", "-s", "workspace-write", "-C", ws.dir];
    if (arm === "groot") {
      args.push("-c", 'mcp_servers.groot.command="node"', "-c", `mcp_servers.groot.args=[${JSON.stringify(CLI)}]`, "-c", 'mcp_servers.groot.env={GROOT_LOG="error"}',
        // Without this, `codex exec` (approval policy never) fails every MCP call: "requires approval".
        "-c", 'mcp_servers.groot.default_tools_approval_mode="approve"');
    }
    args.push(task.prompt);
    const t0 = Date.now();
    const child = spawn("codex", args, { cwd: ws.dir, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, TIMEOUT_MS);
    await new Promise((r) => child.on("close", r));
    clearTimeout(timer);
    const wallS = Math.round((Date.now() - t0) / 100) / 10;
    const events: Ev[] = out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
    const usage = { input: 0, cached: 0, output: 0, reasoning: 0 };
    let finalText = "", messages = 0, fileChanges = 0, rateLimited = LIMIT.test(err) || events.some((e) => e.type === "error" && LIMIT.test(JSON.stringify(e)));
    const groot: Record<string, number> = {}, otherMcp: Record<string, number> = {}, shell: Record<string, number> = {}, commands: string[] = [];
    let shellCalls = 0, mcpTools = 0, mcpFailed = 0;
    for (const e of events) {
      if (e.type === "turn.completed" && e.usage) {
        usage.input += e.usage.input_tokens ?? 0;
        usage.cached += e.usage.cached_input_tokens ?? 0;
        usage.output += e.usage.output_tokens ?? 0;
        usage.reasoning += e.usage.reasoning_output_tokens ?? 0;
      }
      if (e.type !== "item.completed" || !e.item) continue;
      const it = e.item as Record<string, string>;
      if (it.type === "agent_message") { messages++; finalText = it.text ?? ""; }
      else if (it.type === "file_change") fileChanges++;
      else if (it.type === "mcp_tool_call") {
        mcpTools++;
        if (it.status === "failed") mcpFailed++;
        const m = it.server === "groot" ? groot : otherMcp;
        m[it.tool ?? "?"] = (m[it.tool ?? "?"] ?? 0) + 1;
      } else if (it.type === "command_execution") {
        shellCalls++;
        const c = (it.command ?? "").split(ws.base).join("<ws>");
        commands.push(c.slice(0, 300));
        for (const t of shellTools(c)) shell[t] = (shell[t] ?? 0) + 1;
      }
    }
    const check = task.check(ws.dir, finalText);
    const leftover = await cleanup(ws);
    return { arm, run: i, finalText: finalText.split(ws.base).join("<ws>").slice(0, 600), pass: check.pass, reason: check.pass ? "ok" : String(check.reason ?? check), wallS, timedOut, rateLimited, messages, toolCalls: shellCalls + mcpTools + fileChanges, shellCalls, mcpCalls: mcpTools, mcpFailed, fileChanges, usage, groot, otherMcp, shell, commands, leftover, stderrTail: err.trim().split("\n").slice(-3).join(" | ").split(ws.base).join("<ws>").slice(0, 300) };
  } catch (e) {
    await cleanup(ws);
    throw e;
  }
}

const version = spawnSync("codex", ["--version"], { encoding: "utf8" }).stdout.trim();
const rows: Record<string, unknown>[] = [];
const save = () => writeFileSync(join(import.meta.dirname, "results", `${OUT}.json`), `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), task: TASK, codex: version, model: "gpt-6-luna (Codex default, default effort)", sandbox: "workspace-write", rows }, null, 1)}\n`);
for (let i = 1; i <= Number(REPEATS); i++) {
  for (const arm of (i % 2 ? ["plain", "groot"] : ["groot", "plain"]) as ("plain" | "groot")[]) {
    const row = await run(arm, i);
    rows.push(row);
    save();
    console.error(JSON.stringify({ ...row, commands: undefined }));
    if (row.rateLimited) { console.error("RATE LIMIT: stopping"); process.exit(2); }
  }
}
