// S17 part 2: a small live check on a private TS repo. Do agents read less code with `groot` on PATH?
// Usage: bun run build && bun spikes/s17-live.ts <base-copy> <work-dir> [repeats=3] [per-run-cap=0.35] [total-cap=2.40]
// <base-copy>: a `git archive` copy of the repo (no .git, no .claude, no .mcp.json) with node_modules.
// Spends real money (sonnet, effort medium). Arms: `plain` (no groot) and `groot` (wrapper on PATH +
// the shipped block appended to the copy's CLAUDE.md). Raw transcripts stay in <work-dir>; the repo
// gets counts only (spikes/results/s17-live.json), tasks by letter.
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv } from "../bench/ab/arms.ts";
import { parseStream } from "../bench/ab/stream.ts";
import { grootShellCommands, isTsJsFile, resultText, shellCodeRead } from "../bench/usage-scan.ts";

const [BASE = "", WORK = "", REPEATS = "3", CAP = "0.35", TOTAL_CAP = "2.40"] = process.argv.slice(2);
if (!BASE || !WORK) throw new Error("usage: bun spikes/s17-live.ts <base-copy> <work-dir> [repeats] [cap] [total-cap]");
const GROOT = join(import.meta.dirname, "..", "dist", "groot.js");
const OUT = join(import.meta.dirname, "results", "s17-live.json");
const ONLY = process.env.S17_ONLY?.split(","); // e.g. "A:plain" for a cost probe

type Json = Record<string, unknown>;
const sh = (cwd: string, cmd: string) =>
  spawnSync("sh", ["-c", cmd], { cwd, encoding: "utf8", timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });

// ---------- tasks ----------
// The task prompts, set-up and checks name files of the private repo, so they live outside this
// repo: S17_TASKS=<file.ts> exporting `TASKS: Task[]` (A: explain an error path, B: fix a described
// behavior with a planted bug, C: add a small config option). Prompts of A and B carry no symbol name.

export interface Task {
  id: string;
  prompt: string;
  prepare?: (dir: string) => void;
  check: (dir: string, finalText: string) => { pass: boolean; items: Record<string, boolean> };
}

// ---------- per-run metrics from the stream ----------

/** Tool output tokens (chars/4): code shown by cat/sed/head/nl/Read, and groot output. */
export function readTokens(stream: string) {
  const kind = new Map<string, "code" | "groot">();
  const groot: string[] = [];
  let code = 0;
  let grootOut = 0;
  let all = 0;
  let codeCalls = 0;
  for (const line of stream.split("\n")) {
    let e: Json;
    try {
      e = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    const content = ((e.message as Json)?.content ?? []) as Json[];
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (e.type === "assistant" && c.type === "tool_use") {
        const input = (c.input ?? {}) as Json;
        if (c.name === "Read" && isTsJsFile(String(input.file_path ?? ""))) kind.set(String(c.id), "code");
        if (c.name === "Bash") {
          const cmd = String(input.command ?? "");
          const g = grootShellCommands(cmd);
          if (g.length) {
            groot.push(...g);
            kind.set(String(c.id), "groot");
          } else if (shellCodeRead(cmd) && /\.(tsx?|jsx?|mjs)\b/.test(cmd)) kind.set(String(c.id), "code");
        }
      }
      if (e.type === "user" && c.type === "tool_result") {
        const n = resultText(c.content).length;
        all += n;
        const k = kind.get(String(c.tool_use_id));
        if (k === "code") {
          code += n;
          codeCalls++;
        } else if (k === "groot") grootOut += n;
      }
    }
  }
  const t = (x: number) => Math.round(x / 4);
  return { toolOutTokens: t(all), codeReadTokens: t(code), codeReadCalls: codeCalls, grootOutTokens: t(grootOut), grootCmds: groot };
}

// ---------- runner ----------

async function main(): Promise<void> {
  if (!process.env.S17_TASKS) throw new Error("set S17_TASKS to the private task file");
  process.env.S17_BASE = BASE;
  process.env.S17_WORK = WORK;
  const TASKS = ((await import(process.env.S17_TASKS)) as { TASKS: Task[] }).TASKS;
  mkdirSync(join(WORK, "bin"), { recursive: true });
  writeFileSync(join(WORK, "no-mcp.json"), JSON.stringify({ mcpServers: {} }));
  const wrapper = join(WORK, "bin", "groot");
  writeFileSync(wrapper, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$S17_LOG"\nexec node "${GROOT}" "$@"\n`);
  chmodSync(wrapper, 0o755);
  // A user-level `groot` on PATH (dogfood) must not reach either arm: drop its folder from PATH
  // and call `claude` by its full path.
  const claudeBin = sh(WORK, "command -v claude").stdout.trim();
  const userGroot = sh(WORK, "command -v groot").stdout.trim();
  const basePath = (process.env.PATH ?? "")
    .split(":")
    .filter((d) => !userGroot || join(d, "groot") !== userGroot)
    .join(":");
  if (spawnSync("sh", ["-c", "command -v groot"], { env: { PATH: basePath }, encoding: "utf8" }).stdout.trim())
    throw new Error("groot is still on the base PATH");
  const block = spawnSync("node", [GROOT, "instructions"], { encoding: "utf8" }).stdout;

  const rows: Json[] = existsSync(OUT) ? ((JSON.parse(readFileSync(OUT, "utf8")) as Json).rows as Json[]) : [];
  let spent = rows.reduce((a, r) => a + (r.costUsd as number), 0);
  const plans: { task: Task; arm: "plain" | "groot" }[] = [];
  for (let i = 0; i < Number(REPEATS); i++)
    for (const task of TASKS)
      for (const arm of (i % 2 ? ["groot", "plain"] : ["plain", "groot"]) as ("plain" | "groot")[])
        if (!ONLY || ONLY.includes(`${task.id}:${arm}`)) plans.push({ task, arm });
  let n = rows.length;
  for (const p of plans) {
    if (spent >= Number(TOTAL_CAP)) {
      console.error(`total cap reached: $${spent.toFixed(2)}`);
      break;
    }
    n++;
    const dir = join(WORK, `run-${n}`);
    const log = join(WORK, `run-${n}.groot.log`);
    rmSync(dir, { recursive: true, force: true });
    cpSync(BASE, dir, { recursive: true });
    try {
      p.task.prepare?.(dir);
      if (p.arm === "groot") writeFileSync(join(dir, "CLAUDE.md"), `@AGENTS.md\n\n${block}`);
      sh(dir, "git init -q && git add -A && git -c user.name=s17 -c user.email=s17@local commit -qm base");
      const env: Record<string, string> = {
        ...cleanEnv(process.env),
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
        ENABLE_CLAUDEAI_MCP_SERVERS: "false",
        DISABLE_AUTOUPDATER: "1",
        S17_LOG: log,
        PATH: basePath,
      };
      if (p.arm === "groot") env.PATH = `${join(WORK, "bin")}:${basePath}`;
      const args = ["-p", p.task.prompt, "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", "sonnet", "--effort", "medium", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", join(WORK, "no-mcp.json"), "--disallowedTools", "WebFetch", "WebSearch", "Agent", "Task", "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "Read", "Grep", "Glob", "Edit", "Write", "--max-budget-usd", CAP];
      const r = spawnSync(claudeBin, args, { cwd: dir, env, encoding: "utf8", input: "", timeout: 900_000, maxBuffer: 256 * 1024 * 1024 });
      writeFileSync(join(WORK, `run-${n}-${p.task.id}-${p.arm}.jsonl`), r.stdout);
      const m = parseStream(r.stdout);
      const check = p.task.check(dir, m.finalText);
      const tok = readTokens(r.stdout);
      const wrapped = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).length : 0;
      const row = {
        task: p.task.id,
        arm: p.arm,
        pass: check.pass,
        items: check.items,
        turns: m.turns,
        toolCalls: m.toolCalls,
        costUsd: Number(m.costUsd.toFixed(3)),
        ...tok,
        grootWrapperCalls: wrapped,
        durationS: Math.round(m.durationMs / 1000),
        stop: m.stop,
      };
      spent += row.costUsd;
      rows.push(row);
      console.error(JSON.stringify(row));
      writeFileSync(OUT, `${JSON.stringify({ date: new Date().toISOString(), claude: m.start?.version, model: "sonnet", effort: "medium", repo: "a private TS repo of about 45,000 lines", rows }, null, 1)}\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.error("total cost", spent.toFixed(2));
}

if (import.meta.main) await main();
