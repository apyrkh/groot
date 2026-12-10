import { describe, expect, test } from "bun:test";
import {
  ALL_ARMS,
  ARMS,
  bashKey,
  checkStart,
  hasGroot,
  hasInstr,
  parseStream,
  type StartInfo,
  toolKey,
} from "../../bench/ab/stream";

describe("arms", () => {
  test("the default set stays the four original arms; the instr arms are extra", () => {
    expect(ARMS).toEqual(["plain", "plain+groot", "rich", "rich+groot"]);
    expect(ALL_ARMS).toEqual([...ARMS, "plain+groot+instr", "rich+groot+instr"]);
  });
  test("instr arms have groot and the block", () => {
    expect(ALL_ARMS.filter(hasInstr)).toEqual(["plain+groot+instr", "rich+groot+instr"]);
    expect(hasGroot("plain+groot+instr")).toBe(true);
    expect(hasGroot("rich")).toBe(false);
  });
});

// Small synthetic transcripts in the stream-JSON shape (no real session data).
const init = (over: Record<string, unknown> = {}) => ({
  type: "system",
  subtype: "init",
  model: "claude-sonnet-5-5",
  claude_code_version: "2.1.334",
  tools: ["Bash", "Read", "Edit"],
  mcp_servers: [],
  plugins: [{ name: "cc-plugin-verbs", source: "cc-plugin-verbs@builtin" }],
  skills: [],
  slash_commands: [],
  sandbox_enabled: true,
  ...over,
});
const use = (name: string, input: object, parent: string | null = null) => ({
  type: "assistant",
  parent_tool_use_id: parent,
  message: { content: [{ type: "tool_use", id: "t", name, input }] },
});
const result = (over: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  num_turns: 7,
  duration_ms: 42_000,
  total_cost_usd: 0.31,
  usage: {
    input_tokens: 10,
    output_tokens: 900,
    cache_creation_input_tokens: 20_000,
    cache_read_input_tokens: 150_000,
  },
  permission_denials: [],
  result: "done\nANSWER:\nbasePath",
  ...over,
});
const stream = (...events: object[]) => events.map((e) => JSON.stringify(e)).join("\n");

describe("parseStream", () => {
  test("each groot command of a chained shell line counts (&&, ;, a new line)", () => {
    const m = parseStream(
      stream(
        init(),
        use("Bash", { command: "groot def a && groot refs b src/x.ts:3 --offset 30" }),
        use("Bash", { command: "cd /r; groot outline src/a.ts; groot at 'src/a;b.ts:4'" }),
        use("Bash", { command: "rg x src && cat a.ts" }),
        use("Bash", { command: 'groot def c\ngroot grep "a\\"; b" src' }),
        result(),
      ),
    );
    expect(m.calls).toEqual({
      "groot:def": 2,
      "groot:refs": 1,
      "groot:outline": 1,
      "groot:at": 1,
      "groot:grep": 1,
      "Bash:rg": 1,
    });
    expect(m.toolCalls).toBe(4);
    expect(m.traces.bodyTrue).toBe(2);
    expect(m.traces.referencePages).toBe(1);
  });

  test("reads the start event, tool calls, result and traces", () => {
    const m = parseStream(
      stream(
        init(),
        use("Bash", { command: "rg -n -w mergePath src" }),
        use("Bash", { command: "cd src && grep -rn x ." }),
        use("Bash", { command: "FOO=1 ls -la" }),
        use("Bash", { command: "groot def run src/a.ts:3" }),
        use("Read", { file_path: "/tmp/x/repo/src/a.ts" }),
        use("Bash", {
          command: "cd /tmp/x/repo && GROOT_LOG=error groot refs run src/a.ts:3 --offset 50",
        }),
        use("mcp__groot__groot", { command: "refs run src/a.ts:3 --offset 50" }),
        use("Read", { file_path: "/tmp/x/repo/src/a.ts" }),
        use("Task", { prompt: "look" }),
        use("Bash", { command: "rg foo" }, "toolu_parent"),
        use("ToolSearch", { query: "groot" }),
        result(),
      ),
    );
    expect(m.start?.model).toBe("claude-sonnet-5-5");
    expect(m.start?.mcpServers).toEqual([]);
    expect(m.calls).toEqual({
      "Bash:rg": 1,
      "Bash:grep": 1,
      "Bash:other": 1,
      "groot:def": 1,
      Read: 2,
      "groot:refs": 2,
      Agent: 1,
      ToolSearch: 1,
    });
    expect(m.subCalls).toEqual({ "Bash:rg": 1 });
    expect(m.toolCalls).toBe(11);
    expect(m.traces).toEqual({ bodyTrue: 1, readAfterNav: 1, referencePages: 2 });
    expect(m.turns).toBe(7);
    expect(m.costUsd).toBe(0.31);
    expect(m.usage).toEqual({ input: 10, output: 900, cacheWrite: 20_000, cacheRead: 150_000 });
    expect(m.stop).toBe("done");
    expect(m.finalText).toContain("ANSWER:");
  });

  test("stop reasons: budget and error", () => {
    expect(parseStream(stream(result({ subtype: "error_max_budget_usd" }))).stop).toBe("budget");
    expect(parseStream(stream(result({ is_error: true, terminal_reason: "api_error" }))).stop).toBe(
      "error",
    );
    expect(parseStream(stream(init())).stop).toBe("none");
  });

  test("skips lines that are not JSON", () => {
    expect(parseStream(`garbage\n${stream(result())}`).turns).toBe(7);
  });

  test("a Bash groot call is a groot command, also after cd and env words", () => {
    expect(toolKey("Bash", { command: "groot refs run" })).toBe("groot:refs");
    expect(toolKey("Bash", { command: "cd a && GROOT_LOG=error groot def x" })).toBe("groot:def");
    expect(toolKey("Bash", { command: "echo groot refs" })).toBe("Bash:other");
    expect(toolKey("mcp__groot__groot", { command: "outline a.ts" })).toBe("groot:outline");
  });

  test("bashKey", () => {
    expect(bashKey("/opt/homebrew/bin/rg -l x")).toBe("Bash:rg");
    expect(bashKey("cd a && cd b; find . -name x")).toBe("Bash:find");
    expect(bashKey("npx tsc --noEmit")).toBe("Bash:npx");
    expect(bashKey("node x.js")).toBe("Bash:other");
  });
});

describe("checkStart", () => {
  const start = (over: Record<string, unknown> = {}): StartInfo =>
    parseStream(stream(init(over))).start as StartInfo;
  const plain = {
    tools: ["Bash", "Read"],
    mcp_servers: [],
    slash_commands: [],
  };

  test("valid starts", () => {
    expect(checkStart(start(), "sonnet")).toEqual([]);
    expect(checkStart(start(), "sonnet")).toEqual([]);
    expect(checkStart(start(plain), "sonnet")).toEqual([]);
  });

  test("a stray MCP server in a plain arm is invalid", () => {
    const s = start({
      ...plain,
      mcp_servers: [{ name: "context7", status: "connected" }],
      tools: ["Bash", "mcp__context7__query"],
    });
    expect(checkStart(s, "sonnet")).toEqual([
      "MCP servers: context7(connected)",
      "MCP tools: mcp__context7__query",
    ]);
  });

  test("a groot MCP server or tool is invalid in every arm", () => {
    const s = start({
      mcp_servers: [{ name: "groot", status: "connected" }],
      tools: ["Bash", "mcp__groot__groot"],
    });
    expect(checkStart(s, "sonnet")).toEqual([
      "MCP servers: groot(connected)",
      "MCP tools: mcp__groot__groot",
    ]);
  });

  test("a leftover user skill, plugin or slash command is invalid", () => {
    const s = start({
      ...plain,
      skills: ["bmad-help"],
      slash_commands: ["bmad-help"],
      plugins: [{ name: "figma", source: "figma@marketplace" }],
      tools: ["Bash", "Skill", "WebFetch"],
    });
    expect(checkStart(s, "sonnet")).toEqual([
      "tools that must be off: Skill,WebFetch",
      "skills: 1",
      "slash commands: bmad-help",
      "plugins: figma",
    ]);
  });

  test("sandbox off, other model, no start event", () => {
    expect(checkStart(start({ ...plain, sandbox_enabled: false }), "sonnet")).toEqual([
      "sandbox off",
    ]);
    expect(checkStart(start(plain), "opus")).toEqual(["model claude-sonnet-5-5, asked for opus"]);
    expect(checkStart(null, "sonnet")).toEqual(["no start event"]);
  });
});
