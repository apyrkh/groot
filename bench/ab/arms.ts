// Pure: the `claude -p` command, settings, MCP config and environment of one run in one arm
// (design Decision 3). No I/O: the caller writes the JSON files and the shim folders.
import { type Arm, hasGroot, isRich } from "./stream";

/** Harness settings: sandboxed shell, no auto memory. */
export const SETTINGS = { sandbox: { enabled: true }, autoMemoryEnabled: false };

/** No arm has an MCP server: with `--strict-mcp-config`, a stray server makes the run invalid. */
export const EMPTY_MCP_CONFIG = { mcpServers: {} };

export interface ArmInput {
  arm: Arm;
  prompt: string;
  model: string;
  effort: string;
  maxBudgetUsd: number;
  /** Text of `rich-guidance.md`, appended to the system prompt in rich arms only. */
  guidance: string;
  settingsPath: string;
  mcpPath: string;
  /** Folder with the `rg` and `fd` scripts that exit 127; first on PATH in plain arms. */
  shimDir: string;
  /** Folder with a `groot` script that runs the built command; first on PATH in groot arms. */
  grootDir: string;
  /** The PATH the harness itself has. */
  basePath: string;
}

export interface ArmCommand {
  args: string[];
  /** Env vars set or changed for the run (on top of the harness's own env). */
  env: Record<string, string>;
}

export function buildArm(o: ArmInput): ArmCommand {
  const args = [
    "-p",
    o.prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--model",
    o.model,
    "--effort",
    o.effort,
    "--setting-sources",
    "project,local",
    "--settings",
    o.settingsPath,
    "--strict-mcp-config",
    "--mcp-config",
    o.mcpPath,
    "--disable-slash-commands",
    "--disallowedTools",
    "WebFetch",
    "WebSearch",
    "--permission-mode",
    "acceptEdits",
    "--allowedTools",
    "Bash",
    "--permission-prompts",
    "none",
    "--max-budget-usd",
    o.maxBudgetUsd.toFixed(2),
  ];
  if (isRich(o.arm)) args.push("--append-system-prompt", o.guidance);
  const env: Record<string, string> = {
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    DISABLE_AUTOUPDATER: "1",
  };
  const path = [
    ...(hasGroot(o.arm) ? [o.grootDir] : []),
    ...(isRich(o.arm) ? [] : [o.shimDir]),
    o.basePath,
  ];
  if (path.length > 1) env.PATH = path.join(":");
  return { args, env };
}

/** The shim scripts for plain arms: `rg` and `fd` act as if not installed. */
export const SHIM_SCRIPT = (name: string) =>
  `#!/bin/sh\necho "sh: ${name}: command not found" >&2\nexit 127\n`;

/** The `groot` script of groot arms: runs the built command, as an installed `groot` would. */
export const GROOT_SCRIPT = (grootPath: string) =>
  `#!/bin/sh\nGROOT_LOG=error exec node '${grootPath.replaceAll("'", "'\\''")}' "$@"\n`;

/** The harness's env without the variables of a parent Claude Code session or API settings. */
export function cleanEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !/^(?:CLAUDE|ANTHROPIC)/.test(k)) out[k] = v;
  }
  return out;
}
