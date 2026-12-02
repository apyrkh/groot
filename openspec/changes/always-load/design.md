## Context

- Facts checked (2026-12-02):
  - Claude Code MCP docs (code.claude.com/docs/en/mcp): a tool in `tools/list` with `_meta["anthropic/alwaysLoad"]: true` loads upfront, "if you leave `alwaysLoad` out, those marked tools load upfront". `false` keeps a tool deferred. The operator can still defer all tools with `"alwaysLoad": false` in the server config, and that wins over the server's flag.
  - Versions: the docs say v2.1.285 for the per-tool `false` row and v2.1.287 for the server option; they give no version for `true`. The D5 text says 2.1.285+. The installed binary (2.1.334) contains the field name (`alwaysLoad: "anthropic/alwaysLoad"`) and reads it from `_meta`. We state "2.1.285 or later" in docs and do not claim more.
  - Older clients and other MCP clients ignore unknown `_meta` keys (MCP allows `_meta` on a tool).
- `toolList` in `src/mcp/server.ts` builds the payload from `ToolSpec`; `test/mcp/schema-budget.test.ts` counts exactly that payload (limit 1800). Today 1159 tokens; with the flag on two tools 1181.
- `tools/list` is the only place the flag lives; the guide is separate (item `guide-triggers`).

## Goals / Non-Goals

**Goals:**
- First use of `lsp_rename` and `lsp_references` needs no `ToolSearch` call on Claude Code.
- Measure it in `ab-rerun`.

**Non-Goals:**
- Marking other tools (`symbol_brief`, `outline`, ...). No data asks for it; each one adds about 11 tokens per request or more. Revisit after `ab-rerun`.
- A server-wide `alwaysLoad` setting in the README config (the operator can do that already).

## Decisions

### 1. Flag on `ToolSpec`, mapped in `toolList`

`ToolSpec.alwaysLoad?: boolean`; `toolList` adds `_meta: { "anthropic/alwaysLoad": true }` only when it is set. The core stays transport-agnostic: the field name is MCP/Claude-specific and lives only in `src/mcp/server.ts`.

Alternative: a hardcoded name list in `server.ts`. Rejected: it hides tool facts away from the tool.

### 2. Only the two tools with the proven need

`lsp_rename`: the only tool agents called, and the `ToolSearch` call cost a turn. `lsp_references`: 0 of 20 calls on the callers tasks; the guide (item 2) names its trigger, and the agent must see the tool without a search step to use it. About 300 tokens per request is accepted by the user (D5, §1 Positioning).

### 3. Measure plan (in `ab-rerun`, not here)

- Compare the same tasks with and without the flag: turns, `ToolSearch` calls, groot use rate (first), then tokens and $.
- Rename tasks: `hono-rename`, `click-rename`. Callers tasks: `lsp_references` calls (was 0 of 20).
- Count the `ToolSearch` calls for groot tools: expected 0 for the two tools.

## Decisions without the user

- Name and value follow the docs: `anthropic/alwaysLoad`, boolean, in `_meta`. Only `true` is sent (no `false` on other tools; leaving it out is the default).
- The flag is a plain `alwaysLoad?: boolean` on `ToolSpec` (task 2.1); the test is a new file `test/mcp/always-load.test.ts`.

## Decisions the user must approve

None. (Scope: two tools only, as in D5 item 1.)

## Risks / Trade-offs

- Version note: the docs do not name a minimum for `true`; if an older Claude Code ignores it, nothing breaks, the agent just uses `ToolSearch` as before.
- If an operator sets `"alwaysLoad": false`, our flag is overridden. Expected; documented by Claude Code.
- Fixed cost: the two schemas load in every request on Claude Code (the 300-token figure of D5). Accepted.
