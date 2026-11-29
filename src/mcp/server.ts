import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import pkg from "../../package.json" with { type: "json" };
import { toJsonSchema } from "../core/args";
import type { ToolCore } from "../core/tool-core";
import type { RootResolver } from "./roots";

/** The `tools/list` payload. Exported so the schema budget test counts exactly what clients get. */
export function toolList(tools: McpCore["tools"]) {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: toJsonSchema(t.args),
  }));
}

export type McpCore = Pick<ToolCore, "tools" | "run">;

/**
 * Builds the MCP server. `makeRoots` gets the server so it can ask the client for roots.
 * `tools/list` comes from the core's tool table; `tools/call` goes through `core.run`.
 */
export function createServer(core: McpCore, makeRoots: (server: Server) => RootResolver): Server {
  const server = new Server(
    { name: "groot-mcp", version: pkg.version },
    { capabilities: { tools: {} } },
  );
  const roots = makeRoots(server);

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolList(core.tools) }));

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
