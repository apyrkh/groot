// Pure: the `claude -p` command, settings, MCP config and environment of one run in one arm
// (design Decision 3). No I/O: the caller writes the JSON files and the shim folder.
import { type Arm, hasGroot, hasMap, isRich } from "./stream";

/** Harness settings: sandboxed shell, no auto memory. */
export const SETTINGS = { sandbox: { enabled: true }, autoMemoryEnabled: false };

/**
 * The arm's MCP config: groot as the only server, or none. `pyServer` is the Python language
 * server for groot: a repo copy has no venv of its own, so without it Python calls fail.
 * `javaEnv` is the harness's `GROOT_JAVA_HOME` / `GROOT_JDTLS_PATH` (only those set), for Java.
 */
export function mcpConfig(
  arm: Arm,
  cliPath: string,
  pyServer: string,
  javaEnv: Record<string, string> = {},
  mapServer = "",
): object {
  if (!hasGroot(arm)) return { mcpServers: {} };
  const env = { GROOT_LOG: "error", GROOT_PY_SERVER_PATH: pyServer, ...javaEnv };
  // S13 map arm: the same groot, behind the spike proxy that adds one tool.
  if (hasMap(arm)) {
    if (!mapServer) throw new Error("map arm needs the S13 proxy path");
    return { mcpServers: { groot: { command: "bun", args: [mapServer, cliPath], env } } };
  }
  return { mcpServers: { groot: { command: "node", args: [cliPath], env } } };
}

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
    "mcp__groot",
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
  if (!isRich(o.arm)) env.PATH = `${o.shimDir}:${o.basePath}`;
  return { args, env };
}

/** The shim scripts for plain arms: `rg` and `fd` act as if not installed. */
export const SHIM_SCRIPT = (name: string) =>
  `#!/bin/sh\necho "sh: ${name}: command not found" >&2\nexit 127\n`;

/** The harness's env without the variables of a parent Claude Code session or API settings. */
export function cleanEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && !/^(?:CLAUDE|ANTHROPIC)/.test(k)) out[k] = v;
  }
  return out;
}

/** The Java settings groot gets from the harness env: only the variables that are set. */
export function javaEnvOf(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["GROOT_JAVA_HOME", "GROOT_JDTLS_PATH"]) {
    const v = env[k];
    if (v) out[k] = v;
  }
  return out;
}
