import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import pkg from "../../package.json" with { type: "json" };
import { toJsonSchema } from "../core/args";
import type { ToolCore } from "../core/tool-core";
import { PROMPT_NAME, RESOURCE_URI, renderServerInstructions } from "../guide";
import type { LanguageProvider } from "../providers/types";
import type { RootResolver } from "./roots";

/** MCP "resource not found" error code (not in the SDK enum). */
const RESOURCE_NOT_FOUND = -32002;

/** The `tools/list` payload. Exported so the schema budget test counts exactly what clients get. */
export function toolList(tools: McpCore["tools"]) {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: toJsonSchema(t.args),
    // Claude Code loads these upfront; other clients ignore the key.
    ...(t.alwaysLoad ? { _meta: { "anthropic/alwaysLoad": true } } : {}),
  }));
}

export type McpCore = Pick<ToolCore, "tools" | "run">;

/**
 * Builds the MCP server. `makeRoots` gets the server so it can ask the client for roots.
 * `tools/list` comes from the core's tool table; `tools/call` goes through `core.run`.
 */
export function createServer(
  core: McpCore,
  makeRoots: (server: Server) => RootResolver,
  active: readonly Pick<LanguageProvider, "label" | "engineLinks">[] = [],
): Server {
  const guide = renderServerInstructions(active);
  const server = new Server(
    { name: "groot-mcp", version: pkg.version },
    {
      capabilities: { tools: {}, prompts: {}, resources: {} },
      instructions: renderServerInstructions(active),
    },
  );
  const roots = makeRoots(server);

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolList(core.tools) }));

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [{ name: PROMPT_NAME, description: "When and how to use groot tools" }],
  }));
  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (request.params.name !== PROMPT_NAME) {
      throw new McpError(ErrorCode.InvalidParams, `unknown prompt "${request.params.name}"`);
    }
    return {
      messages: [{ role: "user" as const, content: { type: "text" as const, text: guide } }],
    };
  });
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: RESOURCE_URI,
        name: "groot guide",
        description: "When and how to use groot tools",
        mimeType: "text/markdown",
      },
    ],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (request.params.uri !== RESOURCE_URI) {
      throw new McpError(RESOURCE_NOT_FOUND, `unknown resource "${request.params.uri}"`);
    }
    return { contents: [{ uri: RESOURCE_URI, mimeType: "text/markdown", text: guide }] };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const root = await roots.resolve();
    const result = await core.run(request.params.name, request.params.arguments, {
      root,
      signal: extra.signal,
    });
    return {
      content: [{ type: "text" as const, text: result.text }],
      ...(result.isError ? { isError: true } : {}),
    };
  });

  return server;
}
