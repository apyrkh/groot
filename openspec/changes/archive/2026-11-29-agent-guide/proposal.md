## Why

Agents pick grep or Read by habit, because nothing tells them when groot is the better tool. This item is C8 item 4 (C2 "Plan choices", A3 naming): ship a short routing guide through every channel a client can use. Each later tool item adds one line to it.

## What Changes

- The MCP server sends `instructions` on `initialize`: a routing guide of at most 250 tokens (o200k proxy). It says when to use groot (medium and large repos, aliases, barrels, overloaded names, multi-file renames; tiny repos are fine with `rg`/`tsc`), how to address a symbol, how to page, when snippets are on or off, `lsp_rename` instead of Read + Edit, `lsp_diagnostics` after edits, and `groot_status` for troubleshooting.
- The same text is an MCP prompt `groot_guide` and an MCP resource `groot://guide`. The server now declares the `prompts` and `resources` capabilities.
- `skills/groot/SKILL.md` ships in the npm package (`files`). The README has a short install block.
- One source file holds the guide text as a list of lines. A test keeps `SKILL.md` equal to what that source renders.
- No `groot-mcp skill install` subcommand (C2): the bin only runs the MCP server.

## Capabilities

### New Capabilities

- `agent-guide`: the guide text, its token budget, and the channels that carry it.

### Modified Capabilities

- `mcp-server`: `initialize` carries `instructions`; the prompt and resource are listed and readable.
- `release`: the package includes `SKILL.md`; the README explains how to install it.

## Impact

- Code: new `src/guide.ts`, `src/mcp/server.ts`, a small `scripts/gen-skill.ts`, `package.json` (`files`, a script).
- Tests: `test/mcp/guide.test.ts` (budget, SKILL.md sync), `test/mcp/server.test.ts`, `test/e2e.test.ts`, `bench/smoke-install.sh` (pack check).
- Docs: `README.md`.
- No new dependencies. No change to locked decisions or scope.
