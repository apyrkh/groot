import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import pkg from "../../package.json" with { type: "json" };
import type { ToolCore } from "../core/tool-core";
import { renderServerInstructions } from "../guide";
import type { LanguageProvider } from "../providers/types";
import { runShell, type ShellDeps, stderrText } from "../shell/shell";
import { splitCommand } from "../shell/split";
import type { RootResolver } from "./roots";

export const COMMAND_TOOL = "groot";
export const STATUS_TOOL = "groot_status";

/**
 * The `tools/list` payload: two fixed tools. Every command of the shell command runs through
 * `groot`, the ones that write files included, so the tool is not marked read-only.
 * Exported so the schema budget test counts exactly what clients get.
 */
export const TOOL_LIST = [
  {
    name: COMMAND_TOOL,
    description:
      "TypeScript and JavaScript code navigation by a real language server. One groot command per call, for example `def <name>`, `refs <name>`, `grep <pattern> src`; `--help` lists every command. Not a shell: no pipes. `rename` and `mv` write files unless `--dry-run` is given.",
    inputSchema: {
      type: "object" as const,
      properties: { command: { type: "string", description: "A groot command line" } },
      required: ["command"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
    // Claude Code loads this tool upfront; other clients ignore the key.
    _meta: { "anthropic/alwaysLoad": true },
  },
  {
    name: STATUS_TOOL,
    description:
      "State of this groot server and its language servers, when a call is slow or fails.",
    inputSchema: { type: "object" as const, properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
];

export const unknownTool = (name: string) =>
  `unknown tool "${name}"; send a groot command line to the ${COMMAND_TOOL} tool (--help lists the commands)`;
export const extraArgument = (key: string) =>
  `unknown argument "${key}"; nothing ran. The tool takes only command: put flags such as --dry-run into the command line`;
export const NO_COMMAND = `give one argument, command: a groot command line (--help lists the commands)`;

export interface McpDeps {
  core: Pick<ToolCore, "run">;
  /** Gets the server so it can ask the client for roots. */
  makeRoots: (server: Server) => RootResolver;
  /** What `runShell` needs for a working directory (a real path). */
  shell: (cwd: string) => ShellDeps;
  /** Realpath of the working directory; the path itself when it cannot be resolved. */
  realpath: (path: string) => Promise<string>;
  /** The languages present in the workspace, for the `instructions`. */
  active?: readonly Pick<LanguageProvider, "label" | "engineLinks">[];
}

/**
 * Builds the MCP server: a second way to send a groot command line. `tools/call` splits the
 * line and runs the shell front end; the answer is what the `groot` bin writes for it.
 */
export function createServer(deps: McpDeps): Server {
  const server = new Server(
    { name: "groot-mcp", version: pkg.version },
    { capabilities: { tools: {} }, instructions: renderServerInstructions(deps.active ?? []) },
  );
  const roots = deps.makeRoots(server);
  const reply = (text: string, isError: boolean) => ({
    content: [{ type: "text" as const, text }],
    ...(isError ? { isError: true } : {}),
  });
  const fail = (line: string) => reply(`groot: ${line}\n`, true);

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_LIST }));

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { name, arguments: args } = request.params;
    // The working directory of the call: the client's root, as a shell has its own.
    const cwd = await deps.realpath(await roots.resolve());
    if (name === STATUS_TOOL) {
      const res = await deps.core.run(STATUS_TOOL, {}, { root: cwd, signal: extra.signal });
      return reply(res.text, res.isError === true);
    }
    if (name !== COMMAND_TOOL) return fail(unknownTool(name));
    const command = args?.command;
    if (typeof command !== "string") return fail(NO_COMMAND);
    // Never drop an argument silently: an old `dryRun: true` must not turn into a real write.
    const extraKey = Object.keys(args ?? {}).find((k) => k !== "command");
    if (extraKey !== undefined) return fail(extraArgument(extraKey));
    const split = splitCommand(command);
    if ("error" in split) return fail(split.error);
    const out = await runShell({ ...deps.shell(cwd), signal: extra.signal }, split.words);
    return reply(out.stdout + stderrText(out), out.code === 1);
  });

  return server;
}
