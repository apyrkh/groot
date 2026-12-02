import { describe, expect, test } from "bun:test";
import { buildArm, javaEnvOf, mcpConfig } from "../../bench/ab/arms";
import {
  aggregate,
  baselineTable,
  median,
  privacyScan,
  type RunRecord,
  spread,
} from "../../bench/ab/report";
import type { Arm } from "../../bench/ab/stream";

const run = (arm: Arm, costUsd: number, over: Partial<RunRecord> = {}): RunRecord => ({
  id: `t-${arm}-${costUsd}`,
  task: "t",
  arm,
  repeat: 1,
  model: "sonnet",
  effort: "medium",
  version: "2.1.334",
  valid: true,
  invalidReasons: [],
  pass: true,
  checkReason: "ok",
  stop: "done",
  stopDetail: "success",
  turns: 10,
  toolCalls: 8,
  costUsd,
  usage: { input: 1, output: 100, cacheWrite: 1000, cacheRead: 10_000 },
  wallMs: 60_000,
  calls: { "Bash:rg": 2, Read: 3 },
  subCalls: {},
  permissionDenials: 0,
  traces: { bodyTrue: 0, readAfterNav: 0, referencePages: 0 },
  ...over,
});

describe("median and spread", () => {
  test("odd, even, empty", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(spread([0.5, 0.2, 0.9])).toEqual({ median: 0.5, min: 0.2, max: 0.9 });
  });
});

describe("aggregate and tables", () => {
  const runs = [
    run("plain", 0.2),
    run("plain", 0.4, { pass: false }),
    run("plain", 0.3),
    run("plain+groot", 0.1, { calls: { "groot:lsp_references": 2 } }),
    run("rich", 0.25),
    run("rich+groot", 0.15),
    run("plain+groot+instr", 0.12),
    run("rich+groot+instr", 0.14),
    run("rich+groot", 9, { valid: false, invalidReasons: ["MCP servers: x"] }),
  ];
  const stats = aggregate(runs);

  test("pass k/n and spread per arm; invalid runs left out", () => {
    const plain = stats.find((s) => s.arm === "plain");
    expect(plain?.n).toBe(3);
    expect(plain?.pass).toBe(2);
    expect(plain?.costUsd).toEqual({ median: 0.3, min: 0.2, max: 0.4 });
    expect(plain?.inputTokens.median).toBe(11_001);
    const rg = stats.find((s) => s.arm === "rich+groot");
    expect(rg?.n).toBe(1);
    expect(rg?.costUsd.max).toBe(0.15);
  });

  test("two baselines, never mixed", () => {
    const plain = baselineTable(stats, "plain");
    const rich = baselineTable(stats, "rich");
    expect(plain).toContain("| t | plain | 2/3 | 0.30 (0.20-0.40) |");
    expect(plain).toContain("| t | plain+groot | 1/1 | 0.10 |");
    expect(plain).not.toContain("| rich");
    expect(rich).toContain("| t | rich | 1/1 |");
    expect(rich).toContain("| t | rich+groot | 1/1 | 0.15 |");
    expect(rich).not.toContain("| plain");
    expect(plain).toContain("| 2 / 0 / 0 / 0 |");
    expect(plain).toContain("| t | plain+groot+instr | 1/1 | 0.12 |");
    expect(plain).not.toContain("rich+groot+instr");
    expect(rich).toContain("| t | rich+groot+instr | 1/1 | 0.14 |");
  });
});

describe("privacyScan", () => {
  test("finds a planted home path; clean text passes", () => {
    const json = JSON.stringify({ cwd: "/Users/someone/work/x", ok: 1 });
    expect(privacyScan(json, ["/Users/someone", "groot-ab-"])).toEqual(["/Users/someone"]);
    expect(privacyScan('{"ok":1}', ["/Users/someone", "ab"])).toEqual([]);
  });
});

describe("buildArm", () => {
  const base = {
    prompt: "do it",
    model: "sonnet",
    effort: "medium",
    maxBudgetUsd: 1.5,
    guidance: "use rg",
    settingsPath: "/s.json",
    mcpPath: "/m.json",
    shimDir: "/shim",
    basePath: "/usr/bin",
  };
  const common = [
    "-p",
    "do it",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--model",
    "sonnet",
    "--effort",
    "medium",
    "--setting-sources",
    "project,local",
    "--settings",
    "/s.json",
    "--strict-mcp-config",
    "--mcp-config",
    "/m.json",
    "--disable-slash-commands",
    "--disallowedTools",
    "WebFetch",
    "WebSearch",
    "--permission-mode",
    "acceptEdits",
    "--allowedTools",
    "Bash",
    "mcp__groot",
    "--permission-prompts",
    "none",
    "--max-budget-usd",
    "1.50",
  ];
  const env = {
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    DISABLE_AUTOUPDATER: "1",
  };

  test("plain arms: shim first on PATH, no guidance", () => {
    for (const arm of ["plain", "plain+groot"] as const) {
      expect(buildArm({ ...base, arm })).toEqual({
        args: common,
        env: { ...env, PATH: "/shim:/usr/bin" },
      });
    }
  });

  test("rich arms: guidance appended, PATH untouched", () => {
    for (const arm of ["rich", "rich+groot"] as const) {
      expect(buildArm({ ...base, arm })).toEqual({
        args: [...common, "--append-system-prompt", "use rg"],
        env,
      });
    }
  });

  test("Java settings reach groot arms only, and only when set", () => {
    const java = javaEnvOf({ GROOT_JAVA_HOME: "/jdk", GROOT_JDTLS_PATH: "", OTHER: "x" });
    expect(java).toEqual({ GROOT_JAVA_HOME: "/jdk" });
    const cfg = mcpConfig("plain+groot", "/g/cli.js", "/g/py", java) as {
      mcpServers: { groot: { env: Record<string, string> } };
    };
    expect(cfg.mcpServers.groot.env.GROOT_JAVA_HOME).toBe("/jdk");
    expect(mcpConfig("plain", "/g/cli.js", "/g/py", java)).toEqual({ mcpServers: {} });
  });

  test("MCP config: groot only in groot arms", () => {
    expect(mcpConfig("plain", "/g/cli.js", "/g/py")).toEqual({ mcpServers: {} });
    expect(mcpConfig("rich", "/g/cli.js", "/g/py")).toEqual({ mcpServers: {} });
    // The Python server is passed: a repo copy has no venv, so groot would find none (full run).
    expect(mcpConfig("rich+groot", "/g/cli.js", "/g/py")).toEqual({
      mcpServers: {
        groot: {
          command: "node",
          args: ["/g/cli.js"],
          env: { GROOT_LOG: "error", GROOT_PY_SERVER_PATH: "/g/py" },
        },
      },
    });
  });
});
