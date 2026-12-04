// The zero-cost isolation probe (design Decision 3): runs `claude -p` in each arm against a local
// fake Anthropic API, so no request can reach a model. The fake API records request bodies (never
// headers), answers the first turn with one scripted Bash call and the second with "done".
// The probe asserts what the model would have seen: no user instructions, memory or skills, only
// the arm's tools, the rich text only in rich arms, groot's guide only in groot arms, and the
// shell result (rg / fd hidden in plain arms; tsc and vitest work in the sandbox).
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { INSTRUCTIONS_HEADER, INSTRUCTIONS_INTRO } from "../../src/guide";
import { type Arm, checkStart, hasGroot, hasInstr, isRich, parseStream } from "./stream";

export interface ProbeRequest {
  path: string;
  model: string;
  tools: string[];
  /** System prompt and all message text, as the model would read it. */
  text: string;
  toolResult: string;
}

type Json = Record<string, unknown>;

function textOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (!Array.isArray(v)) return "";
  return v
    .map((b) => {
      const o = (b ?? {}) as Json;
      if (typeof o.text === "string") return o.text;
      if (o.type === "tool_result") return textOf(o.content);
      return "";
    })
    .join("\n");
}

/** All tool results in the conversation (Claude Code may add text messages after one). */
function toolResultOf(messages: Json[]): string {
  return messages
    .flatMap((m) => (Array.isArray(m.content) ? (m.content as Json[]) : []))
    .filter((b) => b.type === "tool_result")
    .map((b) => textOf(b.content))
    .join("\n");
}

const sseEvent = (type: string, data: object) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

/** A streamed Messages API reply with one content block. */
function sseReply(model: string, block: Json, partial: string | null, stop: string): string {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const start = partial === null ? block : { ...block, input: {} };
  return [
    sseEvent("message_start", {
      message: {
        id: "msg_probe",
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage,
      },
    }),
    sseEvent("content_block_start", { index: 0, content_block: start }),
    ...(partial === null
      ? []
      : [
          sseEvent("content_block_delta", {
            index: 0,
            delta: { type: "input_json_delta", partial_json: partial },
          }),
        ]),
    sseEvent("content_block_stop", { index: 0 }),
    sseEvent("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage }),
    sseEvent("message_stop", {}),
  ].join("");
}

/** The scripted shell command of the probe's first turn. */
export const PROBE_COMMAND = [
  "rg --version | head -1",
  "fd --version",
  'echo "write:$(touch .probe-write && echo ok)"',
  "node_modules/.bin/tsc -p tsconfig.build.json --noEmit && echo TSC_OK",
  "node_modules/.bin/vitest run --coverage.enabled=false src/utils/url.test.ts 2>&1 | grep -E 'Tests +[0-9]'",
  "echo PROBE_END",
].join("; ");

export interface FakeApi {
  url: string;
  requests: ProbeRequest[];
  stop(): void;
}

export function startFakeApi(): FakeApi {
  const requests: ProbeRequest[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      let body: Json = {};
      try {
        body = (await req.json()) as Json;
      } catch {}
      if (url.pathname.endsWith("/count_tokens")) return Response.json({ input_tokens: 100 });
      const messages = (Array.isArray(body.messages) ? body.messages : []) as Json[];
      const tools = (Array.isArray(body.tools) ? body.tools : []).map((t) =>
        String((t as Json).name ?? ""),
      );
      const model = String(body.model ?? "");
      const toolResult = toolResultOf(messages);
      requests.push({
        path: url.pathname,
        model,
        tools,
        text: [textOf(body.system), ...messages.map((m) => textOf(m.content))].join("\n"),
        toolResult,
      });
      const main = tools.includes("Bash");
      let block: Json = { type: "text", text: "done" };
      let partial: string | null = null;
      let stop = "end_turn";
      if (main && !toolResult) {
        block = { type: "tool_use", id: "toolu_probe", name: "Bash" };
        partial = JSON.stringify({ command: PROBE_COMMAND });
        stop = "tool_use";
      }
      if (body.stream !== true) {
        return Response.json({
          id: "msg_probe",
          type: "message",
          role: "assistant",
          model,
          content: [partial === null ? block : { ...block, input: JSON.parse(partial) }],
          stop_reason: stop,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      }
      return new Response(sseReply(model, block, partial, stop), {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, requests, stop: () => server.stop(true) };
}

/** Env for a probe session: dummy key, the fake API, every proxy pointed at a closed port. */
export function probeEnv(apiUrl: string): Record<string, string> {
  const closed = "http://127.0.0.1:9";
  return {
    ANTHROPIC_API_KEY: "sk-ant-probe-dummy",
    ANTHROPIC_BASE_URL: apiUrl,
    HTTPS_PROXY: closed,
    HTTP_PROXY: closed,
    https_proxy: closed,
    http_proxy: closed,
    NO_PROXY: "127.0.0.1,localhost",
    no_proxy: "127.0.0.1,localhost",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
}

/** Long lines of the user's global CLAUDE.md: none may reach a request. */
function userInstructionLines(): string[] {
  const path = `${homedir()}/.claude/CLAUDE.md`;
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length >= 25);
}

export interface ProbeVerdict {
  arm: Arm;
  label: string;
  problems: string[];
  requests: number;
}

/** Checks one probe session's stream and recorded requests against the arm. */
export function judgeProbe(
  arm: Arm,
  label: string,
  stream: string,
  requests: ProbeRequest[],
  guidanceMarker: string,
): ProbeVerdict {
  const problems = [...checkStart(parseStream(stream).start, arm, "sonnet")];
  const main = requests.filter((r) => r.tools.includes("Bash"));
  if (main.length === 0) problems.push("no main-loop request reached the fake API");
  const all = requests.map((r) => r.text).join("\n");
  const leaked = userInstructionLines().filter((l) => all.includes(l));
  if (leaked.length > 0) problems.push(`user CLAUDE.md text in a request (${leaked.length} lines)`);
  if (/auto memory|MEMORY\.md/i.test(all)) problems.push("auto-memory section in a request");
  if (/skills are available/i.test(all)) problems.push("skills list in a request");
  const tools = new Set(requests.flatMap((r) => r.tools));
  for (const t of tools) {
    if (t === "Skill" || t === "WebFetch" || t === "WebSearch") problems.push(`tool ${t} offered`);
    if (t.startsWith("mcp__") && !(hasGroot(arm) && t.startsWith("mcp__groot__"))) {
      problems.push(`tool ${t} offered`);
    }
  }
  // The server `instructions`: the MCP form of the block, told by its intro line.
  const guide = all.includes(INSTRUCTIONS_INTRO.mcp);
  if (guide !== hasGroot(arm)) problems.push(`groot guide ${guide ? "present" : "missing"}`);
  const rich = all.includes(guidanceMarker);
  if (rich !== isRich(arm)) problems.push(`rich guidance ${rich ? "present" : "missing"}`);
  // The block in the copy's CLAUDE.md has the header; the server `instructions` have it too, so
  // the header counts only once more than the guide.
  const instr = all.split(INSTRUCTIONS_HEADER.mcp).length - 1 > (guide ? 1 : 0);
  if (instr !== hasInstr(arm)) problems.push(`instructions block ${instr ? "present" : "missing"}`);
  const result = main.map((r) => r.toolResult).join("\n");
  if (!result.includes("PROBE_END")) problems.push("scripted shell command did not finish");
  const rgHidden = /rg: command not found/.test(result) && /fd: command not found/.test(result);
  const rgShown = /ripgrep \d/.test(result) && /fd \d/.test(result);
  if (isRich(arm) ? !rgShown : !rgHidden) {
    problems.push(`rg/fd ${isRich(arm) ? "not available" : "not hidden"} in the shell`);
  }
  if (!result.includes("write:ok")) problems.push("shell cannot write in the copy");
  if (!result.includes("TSC_OK")) problems.push("tsc failed in the sandbox");
  if (!/Tests +\d+ passed/.test(result)) problems.push("vitest failed in the sandbox");
  return { arm, label, problems, requests: requests.length };
}

/** Runs one `claude` process to the end; returns its stdout. */
export function runClaude(
  args: string[],
  cwd: string,
  env: Record<string, string | undefined>,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn("claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    child.stdout.on("data", (c: Buffer) => {
      stdout += c.toString();
    });
    child.stderr.on("data", (c: Buffer) => {
      stderr += c.toString();
    });
    const t = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);
    child.on("error", (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      stderr += `claude did not start: ${e.message}\n`;
      resolve({ stdout, stderr, code: null, timedOut });
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(t);
      resolve({ stdout, stderr, code, timedOut });
    });
  });
}
