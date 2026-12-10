// Pure: parses a Claude Code stream-JSON transcript (`claude -p --output-format stream-json`)
// into run metrics, and checks the start event against the run's arm. No I/O.

export type Arm =
  | "plain"
  | "plain+groot"
  | "rich"
  | "rich+groot"
  | "plain+groot+instr"
  | "rich+groot+instr";
/** The default arms of a campaign. */
export const ARMS: readonly Arm[] = ["plain", "plain+groot", "rich", "rich+groot"];
/** Every arm: for validation, the probe and the report. */
export const ALL_ARMS: readonly Arm[] = [...ARMS, "plain+groot+instr", "rich+groot+instr"];
export const hasGroot = (arm: Arm): boolean => arm.includes("+groot");
/** The arm adds groot's instructions block as the project `CLAUDE.md`. */
export const hasInstr = (arm: Arm): boolean => arm.includes("+instr");
export const isRich = (arm: Arm): boolean => arm.startsWith("rich");

export interface StartInfo {
  model: string;
  version: string;
  mcpServers: { name: string; status: string }[];
  tools: string[];
  plugins: { name: string; source: string }[];
  skills: number;
  slashCommands: string[];
  sandbox: boolean;
}

export interface Usage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export type StopReason = "done" | "budget" | "error" | "timeout" | "none";

export interface RunMetrics {
  start: StartInfo | null;
  /** Tool calls of the main agent by key: `Read`, `Bash:rg`, `groot:refs` (a `groot` command), ... */
  calls: Record<string, number>;
  /** Tool calls made inside subagents (assistant events with a parent tool id), by key. */
  subCalls: Record<string, number>;
  toolCalls: number;
  turns: number;
  durationMs: number;
  costUsd: number;
  usage: Usage;
  stop: StopReason;
  /** The result event's raw subtype and terminal reason, for the reader. */
  stopDetail: string;
  permissionDenials: number;
  finalText: string;
  traces: { bodyTrue: number; readAfterNav: number; referencePages: number };
}

// First shell words that get their own row; the rest go to `Bash:other`.
const SHELL_WORDS = new Set(["rg", "grep", "fd", "find", "sed", "cat", "head", "git", "npx"]);

/** The key of a shell command: its first word, after leading `cd <dir> &&` and env assignments. */
export function bashKey(command: string): string {
  let rest = command.trim();
  for (;;) {
    const cd = /^cd\s+\S+\s*(?:&&|;)\s*/.exec(rest);
    if (!cd) break;
    rest = rest.slice(cd[0].length);
  }
  const words = rest.split(/\s+/).filter((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
  const first = (words[0] ?? "").replace(/^.*\//, "");
  return `Bash:${SHELL_WORDS.has(first) ? first : "other"}`;
}

/** The words of a `groot` shell command after leading `cd <dir> &&` and env assignments, or undefined. */
export function grootShellLine(command: string): string | undefined {
  let rest = command.trim();
  for (;;) {
    const cd = /^cd\s+\S+\s*(?:&&|;)\s*/.exec(rest);
    if (!cd) break;
    rest = rest.slice(cd[0].length);
  }
  rest = rest.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "");
  return /^groot(?:\s|$)/.test(rest) ? rest : undefined;
}

/** The parts of a shell line split at `&&`, `||`, `;` and new lines outside quotes. */
function shellParts(command: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < command.length; i++) {
    const c = command[i] as string;
    if (quote) {
      if (c === "\\" && quote === '"') {
        cur += c + (command[i + 1] ?? "");
        i++;
        continue;
      }
      if (c === quote) quote = "";
      cur += c;
    } else if (c === "\\") {
      cur += c + (command[i + 1] ?? "");
      i++;
    } else if (c === "'" || c === '"') {
      quote = c;
      cur += c;
    } else if (c === ";" || c === "\n" || ((c === "&" || c === "|") && command[i + 1] === c)) {
      out.push(cur);
      cur = "";
      if (c !== ";" && c !== "\n") i++;
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== "");
}

/** Every `groot` command of a shell line chained with `&&`, `||`, `;` or a new line, in order. */
export function grootShellLines(command: string): string[] {
  return shellParts(command).flatMap((part) => grootShellLine(part) ?? []);
}

/**
 * The command of a `groot` call (a shell line, or the `command` of a stored `mcp__groot__groot` call): its first word (after an optional `groot`), its other
 * words, and the file of the first place among them (`<file>` or `<file>:<line>[:<col>]`).
 */
export function grootCommand(input: Record<string, unknown>): {
  cmd: string;
  words: string[];
  file: string;
} {
  const all = (typeof input.command === "string" ? input.command : "").trim().split(/\s+/);
  const words = all[0] === "groot" ? all.slice(1) : all;
  const place = words.slice(1).find((w) => !w.startsWith("-") && /[/.]/.test(w)) ?? "";
  return {
    cmd: words[0] ?? "",
    words: words.slice(1),
    file: place.replace(/^'|'$/g, "").replace(/(?::\d+){1,2}$/, ""),
  };
}

export function toolKey(name: string, input: Record<string, unknown>): string {
  if (name === "Bash") {
    const line = grootShellLine(typeof input.command === "string" ? input.command : "");
    if (line !== undefined) return `groot:${grootCommand({ command: line }).cmd || "?"}`;
    return bashKey(typeof input.command === "string" ? input.command : "");
  }
  if (name === "mcp__groot__groot") return `groot:${grootCommand(input).cmd || "?"}`;
  if (name.startsWith("mcp__groot__")) return `groot:${name.slice("mcp__groot__".length)}`;
  if (name === "Task") return "Agent";
  return name;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function parseStart(e: Json): StartInfo {
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    model: str(e.model),
    version: str(e.claude_code_version),
    mcpServers: list(e.mcp_servers).map((s) => ({
      name: str(obj(s).name),
      status: str(obj(s).status),
    })),
    tools: list(e.tools).map(str),
    plugins: list(e.plugins).map((p) => ({ name: str(obj(p).name), source: str(obj(p).source) })),
    skills: list(e.skills).length,
    slashCommands: list(e.slash_commands).map(str),
    sandbox: e.sandbox_enabled === true,
  };
}

function stopOf(r: Json): StopReason {
  const subtype = str(r.subtype);
  const terminal = str(r.terminal_reason);
  if (/budget/.test(subtype) || /budget/.test(terminal)) return "budget";
  if (r.is_error === true || subtype !== "success") return "error";
  return "done";
}

const sameFile = (readPath: string, file: string): boolean =>
  file !== "" && (readPath === file || readPath.endsWith(`/${file.replace(/^\.\//, "")}`));

export function parseStream(text: string): RunMetrics {
  const m: RunMetrics = {
    start: null,
    calls: {},
    subCalls: {},
    toolCalls: 0,
    turns: 0,
    durationMs: 0,
    costUsd: 0,
    usage: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
    stop: "none",
    stopDetail: "",
    permissionDenials: 0,
    finalText: "",
    traces: { bodyTrue: 0, readAfterNav: 0, referencePages: 0 },
  };
  // The file named in the main agent's last `def` / `brief` command, until another call.
  let navFile = "";
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let e: Json;
    try {
      e = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    if (e.type === "system" && e.subtype === "init" && !m.start) m.start = parseStart(e);
    else if (e.type === "assistant") {
      const sub = typeof e.parent_tool_use_id === "string" && e.parent_tool_use_id !== "";
      const content = obj(e.message).content;
      for (const b of Array.isArray(content) ? content : []) {
        const block = obj(b);
        if (block.type !== "tool_use") continue;
        const name = str(block.name);
        const input = obj(block.input);
        // A shell line may chain several groot commands (`groot a && groot b`): each counts.
        const lines = name === "Bash" ? grootShellLines(str(input.command)) : [];
        const parts: { input: Json; key: string }[] =
          lines.length > 0
            ? lines.map((line) => ({
                input: { command: line },
                key: toolKey(name, { command: line }),
              }))
            : [{ input, key: toolKey(name, input) }];
        const bucket = sub ? m.subCalls : m.calls;
        for (const p of parts) bucket[p.key] = (bucket[p.key] ?? 0) + 1;
        m.toolCalls++;
        if (sub) continue;
        for (const { key, input: part } of parts) {
          const g = grootCommand(name === "Bash" && lines.length === 0 ? { command: "" } : part);
          const flag = (f: string) => g.words.some((w) => w === f || w.startsWith(`${f}=`));
          // A body: `def` prints it unless `--no-body`; `brief` only with `--body`.
          if (key === "groot:def" ? !flag("--no-body") : key === "groot:brief" && flag("--body"))
            m.traces.bodyTrue++;
          if (
            key === "groot:refs" &&
            flag("--offset") &&
            !/--offset[= ]0(?:\s|$)/.test(str(part.command))
          )
            m.traces.referencePages++;
          if (key === "Read" && sameFile(str(part.file_path), navFile)) m.traces.readAfterNav++;
          navFile = key === "groot:def" || key === "groot:brief" ? g.file : "";
        }
      }
    } else if (e.type === "result") {
      const u = obj(e.usage);
      m.turns = num(e.num_turns);
      m.durationMs = num(e.duration_ms);
      m.costUsd = num(e.total_cost_usd);
      m.usage = {
        input: num(u.input_tokens),
        output: num(u.output_tokens),
        cacheWrite: num(u.cache_creation_input_tokens),
        cacheRead: num(u.cache_read_input_tokens),
      };
      m.stop = stopOf(e);
      m.stopDetail = [str(e.subtype), str(e.terminal_reason)].filter(Boolean).join("/");
      m.permissionDenials = Array.isArray(e.permission_denials) ? e.permission_denials.length : 0;
      m.finalText = str(e.result);
    }
  }
  return m;
}

/**
 * Checks a session's start event: no arm has an MCP server or tool. Returns the problems; empty means valid.
 * `model` is the alias the run asked for (`sonnet`), matched inside the full model id.
 */
export function checkStart(start: StartInfo | null, model: string): string[] {
  if (!start) return ["no start event"];
  const out: string[] = [];
  if (start.mcpServers.length > 0) {
    out.push(`MCP servers: ${start.mcpServers.map((s) => `${s.name}(${s.status})`).join(",")}`);
  }
  const strayMcp = start.tools.filter((t) => t.startsWith("mcp__"));
  if (strayMcp.length > 0) out.push(`MCP tools: ${strayMcp.join(",")}`);
  const blocked = start.tools.filter((t) => t === "WebFetch" || t === "WebSearch" || t === "Skill");
  if (blocked.length > 0) out.push(`tools that must be off: ${blocked.join(",")}`);
  if (start.skills > 0) out.push(`skills: ${start.skills}`);
  const slash = start.slashCommands;
  if (slash.length > 0) out.push(`slash commands: ${slash.join(",")}`);
  const userPlugins = start.plugins.filter((p) => !p.source.endsWith("@builtin"));
  if (userPlugins.length > 0) out.push(`plugins: ${userPlugins.map((p) => p.name).join(",")}`);
  if (!start.sandbox) out.push("sandbox off");
  if (!start.model.includes(model)) out.push(`model ${start.model}, asked for ${model}`);
  return out;
}
