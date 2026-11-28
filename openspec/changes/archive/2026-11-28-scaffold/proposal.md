## Why

The repo has docs but no code. Every later item (A8 items 2-8) needs a package, a type-checked build, tests, CI and a running MCP server to build on. This is build-order item 1, `scaffold`.

## What Changes

- Add the npm package `groot-mcp` with a `bin` that starts the server under `bunx` and `npx`.
- Add strict TypeScript config, lint, and `bun run check` (typecheck, lint, tests).
- Add the runtime adapter (the only place for `Bun.*` and `node:*`) and a stderr logger with `GROOT_LOG`.
- Add an MCP stdio server that declares the tools capability and lists zero tools.
- Add a stdout purity test and an end-to-end test that lists zero tools under Bun and Node.
- Add CI that runs the checks on Bun and Node.

No tools, no LSP, no language code. That is for later items.

## Capabilities

### New Capabilities
- `mcp-server`: stdio MCP server, `bin` entry for `bunx`/`npx`, stdout/stderr rules, logger, zero tools.
- `project-tooling`: strict TypeScript, lint, `bun run check`, tests, and CI on Bun and Node.

### Modified Capabilities

None.

## Impact

- New files: `package.json`, `tsconfig.json`, `biome.json`, `bun.lock`, `src/`, `test/`, `.github/workflows/ci.yml`.
- New dependency: `@modelcontextprotocol/sdk`. Dev dependencies: `typescript`, `@biomejs/biome`, `@types/bun`, `@types/node`.
- `README.md` and `CLAUDE.md` stay as they are (the commands in CLAUDE.md start to exist).
