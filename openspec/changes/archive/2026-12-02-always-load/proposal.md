## Why

The `ab-test` full run (D4, D5) showed agents call groot rarely: 20 of 80 runs, only `lsp_rename`. Claude Code defers MCP tools behind `ToolSearch`, so the agent first sees tool names only, then pays one `ToolSearch` call before the first use. On TS renames that call cancelled the saved retry (turns did not drop). Claude Code lets a server mark tools as always loaded, so the first use costs no `ToolSearch` call. D5 item 1.

## What Changes

- `tools/list` marks `lsp_rename` and `lsp_references` with `_meta: { "anthropic/alwaysLoad": true }`. Other tools are unchanged (still deferred).
- `ToolSpec` gets an optional `alwaysLoad` flag; `toolList` maps it to `_meta`. Other MCP clients ignore the field.
- Costs about 22 tokens more in `tools/list` (measured: 1159 to 1181, limit 1800) and, on Claude Code, the full schema of those two tools in every request.
- No new tool, no change to tool output.

## Capabilities

### New Capabilities

### Modified Capabilities
- `mcp-server`: the "Tool list comes from the core" requirement gains the `_meta` flag on two tools.

## Impact

- `src/core/tool-core.ts` (`ToolSpec`), `src/tools/rename.ts`, `src/tools/references.ts`, `src/mcp/server.ts` (`toolList`).
- Tests: `test/mcp/` (list shape), `test/mcp/schema-budget.test.ts` (already counts `toolList`, so it counts the field).
