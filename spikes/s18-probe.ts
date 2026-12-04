// S18 part 3: live probe. Do agents call `groot map` on their own on orientation tasks, and does it
// shrink the listing and skimming? Spends real money (sonnet, effort medium).
// Usage: bun run build && bun spikes/s18-probe.ts <private-repo> <work-dir> [repeats=3] [total-cap=3]
//        bun spikes/s18-probe.ts <private-repo> <work-dir> --prepare-only   (one bare copy, no runs)
//        bun spikes/s18-probe.ts <private-repo> <work-dir> --recount   (counts again from the saved streams)
// Arms: plain (no groot), groot (shipped `groot` + its instruction block as CLAUDE.md), map (the
// same + `groot map` + one more line). Each run gets a fresh bare copy of the repo (git archive, no
// Markdown, no doc folders, no agent config) in a temp folder outside every repo.
// Committed output holds counts only; answers and streams stay in <work-dir> for blind grading.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "../bench/ab/arms.ts";
import { parseStream } from "../bench/ab/stream.ts";
import { resultText, splitCommand } from "../bench/usage-scan.ts";
import { classifyShell } from "./s18-orientation.ts";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const PREPARE_ONLY = process.argv.includes("--prepare-only");
const [REPO = "", WORK = "", REPEATS = "3", TOTAL_CAP = "3"] = args;
if (!REPO || !WORK) throw new Error("usage: bun spikes/s18-probe.ts <repo> <work-dir> [repeats] [total-cap]");
const ROOT = join(import.meta.dirname, "..");
const GROOT_JS = join(ROOT, "dist", "groot.js");
const CLAUDE_BIN = spawnSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).stdout.trim();
const OUT = join(import.meta.dirname, "results", "s18-probe.json");

type Arm = "plain" | "groot" | "map";
type Task = "A" | "B" | "C";
const PROMPTS: Record<Task, string> = {
  A: "I am new to this project. Which folders under src hold what (one line each)? And where would a new output format for a command go: which files would I change or add?",
  B: "Which parts of this code depend on the terminal, and which are pure? Answer by folder or group of files.",
  C: "Use one subagent (the Agent tool) to answer this question, then report its answer: how does one question given to the one-shot command travel through the code until the answer is printed? Name the main files in order.",
};
const CAP: Record<Task, string> = { A: "0.30", B: "0.30", C: "0.45" };
const MAP_LINE = "- `groot map <folder>` - the files of a folder with their top-level symbols and one-line signatures, in one call (instead of `ls`, `find` and `cat` to learn a folder)";

/** A bare copy: tracked files only, no Markdown (except one the code imports), no docs, no agent config. */
function bareCopy(): { base: string; dir: string } {
  const base = mkdtempSync(join(tmpdir(), "s18-"));
  const dir = join(base, "repo");
  mkdirSync(dir);
  const r = spawnSync("sh", ["-c", `git -C "${REPO}" archive HEAD | tar -x -C "${dir}"`], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`copy failed: ${r.stderr}`);
  const sh = (c: string) => spawnSync("sh", ["-c", c], { cwd: dir, encoding: "utf8" });
  sh("rm -rf .claude .mcp.json .agents docs openspec _bmad _bmad-output");
  // Markdown imported by the code stays: removing it would break the program, not the docs.
  sh(`find . -name '*.md' -not -path './src/*' -delete; find ./src -name '*.md' -not -name '*built-in*' -delete`);
  sh("git init -q && git add -A && git -c user.name=s18 -c user.email=s18@example.invalid commit -qm init");
  return { base, dir };
}

function blockFor(arm: Arm): string {
  const r = spawnSync("node", [GROOT_JS, "instructions"], { encoding: "utf8" });
  const text = r.stdout.trimEnd();
  if (arm !== "map") return `${text}\n`;
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith("- `groot outline"));
  lines.splice(at + 1, 0, MAP_LINE);
  return `${lines.join("\n")}\n`;
}

type Json = Record<string, unknown>;
interface Counts {
  mapCalls: { main: number; sub: number };
  /** Position of the first `groot map` among that agent's tool calls (0 = first move). */
  mapAt: number[];
  grootCalls: Record<string, number>;
  listCalls: number;
  listTokens: number;
  skimCalls: number;
  skimTokens: number;
  /** Commands with ANY listing or whole-file segment, also when mixed with a search or `sed -n`. */
  anyCalls: number;
  anyTokens: number;
  mapTokens: number;
  toolOutputTokens: number;
  subagents: number;
  subFirstMove: string[];
}

const LISTERS = new Set(["ls", "find", "fd", "tree", "eza", "exa"]);
/** Some segment before a pipe lists files or shows whole files (`cat`, `nl`, `head` of several). */
export function hasOrientSegment(cmd: string): boolean {
  return splitCommand(cmd).some((seg) => {
    if (seg.sep === "|") return false;
    const w = seg.words[0] === "do" || seg.words[0] === "then" ? seg.words.slice(1) : seg.words;
    const a = w[0] ?? "";
    const args = w.slice(1).filter((x) => !x.startsWith("-"));
    return LISTERS.has(a) || (a === "rg" && w.includes("--files")) || (a === "git" && w[1] === "ls-files") || a === "cat" || a === "nl" || (a === "head" && (args.length >= 2 || args.some((x) => /[*$]/.test(x))));
  });
}

/** Per-run counts from the stream: main agent and subagents. Tokens are chars/4. */
export function countStream(stream: string): Counts {
  const c: Counts = { mapCalls: { main: 0, sub: 0 }, mapAt: [], grootCalls: {}, listCalls: 0, listTokens: 0, skimCalls: 0, skimTokens: 0, anyCalls: 0, anyTokens: 0, mapTokens: 0, toolOutputTokens: 0, subagents: 0, subFirstMove: [] };
  const kindOf = new Map<string, "list" | "skim" | "map" | "other">();
  const anyOf = new Set<string>();
  const perAgent = new Map<string, number>();
  for (const line of stream.split("\n")) {
    let e: Json;
    try {
      e = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    const content = ((e.message as Json)?.content ?? []) as Json[];
    if (!Array.isArray(content)) continue;
    const agent = typeof e.parent_tool_use_id === "string" && e.parent_tool_use_id ? e.parent_tool_use_id : "main";
    if (e.type === "assistant") {
      for (const b of content) {
        if (b.type !== "tool_use") continue;
        const id = String(b.id);
        const name = String(b.name);
        const input = (b.input ?? {}) as Json;
        const n = perAgent.get(agent) ?? 0;
        perAgent.set(agent, n + 1);
        let kind: "list" | "skim" | "map" | "other" = "other";
        let label = name;
        if (name === "Glob" || name === "LS") kind = "list";
        else if (name === "Read") kind = input.offset || input.limit ? "other" : "skim";
        if (kind !== "other") anyOf.add(id);
        else if (name === "Bash") {
          const cmd = String(input.command ?? "");
          const g = [...cmd.matchAll(/(?:^|[;&|(]\s*|\s)groot\s+([a-z-]+)/g)].map((m) => m[1] as string);
          for (const x of g) c.grootCalls[x] = (c.grootCalls[x] ?? 0) + 1;
          if (g.includes("map")) {
            kind = "map";
            if (agent === "main") c.mapCalls.main++;
            else c.mapCalls.sub++;
            c.mapAt.push(n);
          } else {
            const k = classifyShell(cmd).kind;
            kind = k === "list" ? "list" : k === "skim" || k === "read" ? "skim" : "other";
            if (hasOrientSegment(cmd)) anyOf.add(id);
          }
          label = g.length ? `groot ${g[0]}` : (cmd.trim().split(/\s+/)[0] ?? "bash");
        } else if (name === "Agent" || name === "Task") c.subagents++;
        if (agent !== "main" && n === 0) c.subFirstMove.push(`${kind}:${label}`);
        kindOf.set(id, kind);
      }
    } else if (e.type === "user") {
      for (const b of content) {
        if (b.type !== "tool_result") continue;
        const tok = Math.round(resultText(b.content).length / 4);
        const kind = kindOf.get(String(b.tool_use_id));
        // The Agent tool's result is the subagent's report: it is not tool output of a command.
        if (kind === undefined) continue;
        c.toolOutputTokens += tok;
        if (anyOf.has(String(b.tool_use_id))) {
          c.anyCalls++;
          c.anyTokens += tok;
        }
        if (kind === "list") {
          c.listCalls++;
          c.listTokens += tok;
        } else if (kind === "skim") {
          c.skimCalls++;
          c.skimTokens += tok;
        } else if (kind === "map") c.mapTokens += tok;
      }
    }
  }
  return c;
}

function recount() {
  const j = JSON.parse(readFileSync(OUT, "utf8")) as Json;
  j.rows = (j.rows as Json[]).map((r) => ({ ...r, ...countStream(readFileSync(join(WORK, `${r.task}-${r.arm}-${r.rep}.jsonl`), "utf8")) }));
  writeFileSync(OUT, `${JSON.stringify(j, null, 1)}\n`);
}

function main() {
  if (process.argv.includes("--recount")) return recount();
  if (PREPARE_ONLY) {
    const { base, dir } = bareCopy();
    console.log(JSON.stringify({ base, dir }));
    return;
  }
  mkdirSync(join(WORK, "bin-groot"), { recursive: true });
  mkdirSync(join(WORK, "bin-map"), { recursive: true });
  mkdirSync(join(WORK, "answers"), { recursive: true });
  writeFileSync(join(WORK, "no-mcp.json"), JSON.stringify({ mcpServers: {} }));
  const wrap = (bin: string, target: string) => {
    const p = join(WORK, bin, "groot");
    writeFileSync(p, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$S18_LOG"\nexec ${target} "$@"\n`);
    chmodSync(p, 0o755);
  };
  wrap("bin-groot", `node "${GROOT_JS}"`);
  wrap("bin-map", `env S18_DIR="${import.meta.dirname}" GROOT_JS="${GROOT_JS}" sh "${join(import.meta.dirname, "s18", "groot")}"`);
  // The user's own `groot` (dogfood link) leaves the PATH of every arm.
  const basePath = (process.env.PATH ?? "").split(":").filter((d) => d && !existsSync(join(d, "groot"))).join(":");
  if (spawnSync("sh", ["-c", "command -v groot"], { encoding: "utf8", env: { ...process.env, PATH: basePath } }).stdout.trim())
    throw new Error("groot is on the base PATH: the plain arm would see it");

  const plans: { task: Task; arm: Arm; rep: number }[] = [];
  const arms: Arm[][] = [["plain", "groot", "map"], ["map", "plain", "groot"], ["groot", "map", "plain"]];
  for (let rep = 0; rep < Number(REPEATS); rep++)
    for (const [ti, task] of (["A", "B", "C"] as Task[]).entries())
      for (const arm of arms[(rep + ti) % 3] as Arm[]) plans.push({ task, arm, rep });

  const rows: Json[] = existsSync(OUT) ? ((JSON.parse(readFileSync(OUT, "utf8")) as Json).rows as Json[]) : [];
  let spent = rows.reduce((a, r) => a + (r.costUsd as number), 0);
  const done = new Set(rows.map((r) => `${r.task}-${r.arm}-${r.rep}`));
  for (const p of plans) {
    const key = `${p.task}-${p.arm}-${p.rep}`;
    if (done.has(key)) continue;
    if (spent + Number(CAP[p.task]) > Number(TOTAL_CAP)) {
      console.error(`stop: spent ${spent.toFixed(2)}, next cap ${CAP[p.task]} would pass ${TOTAL_CAP}`);
      break;
    }
    const ws = bareCopy();
    const log = join(WORK, `${key}.groot.log`);
    rmSync(log, { force: true });
    try {
      if (p.arm !== "plain") writeFileSync(join(ws.dir, "CLAUDE.md"), blockFor(p.arm));
      const env: Record<string, string> = { ...cleanEnv(process.env), CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ENABLE_CLAUDEAI_MCP_SERVERS: "false", DISABLE_AUTOUPDATER: "1", S18_LOG: log };
      env.PATH = p.arm === "plain" ? basePath : `${join(WORK, p.arm === "map" ? "bin-map" : "bin-groot")}:${basePath}`;
      const deny = ["WebFetch", "WebSearch", ...(p.task === "C" ? [] : ["Agent", "Task"])];
      const claudeArgs = ["-p", PROMPTS[p.task], "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--model", "sonnet", "--effort", "medium", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", join(WORK, "no-mcp.json"), "--disallowedTools", ...deny, "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "--max-budget-usd", CAP[p.task]];
      const r = spawnSync(CLAUDE_BIN, claudeArgs, { cwd: ws.dir, env, encoding: "utf8", input: "", timeout: 900_000, maxBuffer: 256 * 1024 * 1024 });
      writeFileSync(join(WORK, `${key}.jsonl`), r.stdout);
      const m = parseStream(r.stdout);
      // Answers for blind grading: a random id, the key kept apart.
      const id = Math.random().toString(36).slice(2, 8);
      writeFileSync(join(WORK, "answers", `${p.task}-${id}.txt`), m.finalText);
      writeFileSync(join(WORK, "key.jsonl"), `${JSON.stringify({ id, key })}\n`, { flag: "a" });
      const c = countStream(r.stdout);
      const row = { task: p.task, arm: p.arm, rep: p.rep, ...c, turns: m.turns, toolCalls: m.toolCalls, costUsd: Number(m.costUsd.toFixed(3)), outputTokensModel: m.usage.output, durationS: Math.round(m.durationMs / 1000), stop: m.stop, wrapperCalls: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => l.split(" ")[0]) : [] };
      rows.push(row);
      spent += row.costUsd;
      console.error(JSON.stringify(row));
      writeFileSync(OUT, `${JSON.stringify({ date: new Date().toISOString(), claude: m.start?.version, model: "sonnet", effort: "medium", rows }, null, 1)}\n`);
    } finally {
      rmSync(ws.base, { recursive: true, force: true });
    }
  }
  console.error("total cost", spent.toFixed(2));
}

if (import.meta.main) main();
