## Why

groot should run on its own repo, so we feel its problems in daily work while building D6. The user asked for it on 2026-12-03.

## What Changes

- Add a project `.mcp.json` that starts the groot server from `node dist/cli.js`.
- Add the agent instructions block (from `skills/groot/agent-instructions.md`) to `CLAUDE.md`.
- Add a test that keeps the `CLAUDE.md` block equal to the file.
- Write the setup (build first, server name) in `CLAUDE.md`.

No source code changes. No tool changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-tooling`: the repo ships a project MCP config and the agent instructions block, and a test keeps the block in sync.

## Impact

- New file: `.mcp.json`. Edited: `CLAUDE.md`. New test in `test/`.
- Measure: none. It is daily use.
