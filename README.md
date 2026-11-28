# groot-mcp

One root interface for any language. groot-mcp is an MCP server that gives CLI coding agents real code intelligence: go to definition, find references, hover, diagnostics and rename. Real language servers do the work. The answers are short, to save tokens.

**Status:** discovery is done; there is no code yet. The scope and the build order are in the [project context](docs/project-context.md). Run `./scripts/dev-status.sh` to see where the work stands.

## Use

Not released yet. After v0.1, add it to your agent:

- Claude Code: `claude mcp add groot -- npx -y groot-mcp` (or `bunx groot-mcp`).
- Other MCP clients:

  ```json
  { "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
  ```

v0.1 supports TypeScript and JavaScript. It uses the project's own TypeScript language server when it finds one, and a bundled one otherwise.

## Develop

### Start

Open the repo in Claude Code and run `/dev-orchestrate`. It takes the next item of the build order and runs it: proposal, build, review, pull request, merge. Then it goes on to the next item.

- You approve each proposal with "go". After that, it merges by itself when the review is clean and CI is green.
- It solves most blockers itself. It asks you only about locked decisions, scope, accounts or publishing.

Or step by step: `/dev-help`, `/dev-start`, `/dev-review`, `/dev-ship`.

### How the work is tracked

- [docs/project-context.md](docs/project-context.md) says what to build: the vision, the locked decisions, the v0.1 scope, and the build order (A8). Change it with the BMAD skills.
- `openspec/` says how to build it.
  - Each build-order item becomes one OpenSpec change, on a branch with the same name.
  - An archived change is a done item.
  - A `BLOCKED:` line in a change's `tasks.md` is an open question for you.

### Rules

See [CLAUDE.md](CLAUDE.md). In short:

- stdout is only for MCP; log to stderr.
- Runtime APIs are used only in the adapter.
- Tool output is plain text.

## Docs

- [Project context & roadmap](docs/project-context.md)
- [Agent rules](CLAUDE.md)
- [OpenSpec specs](openspec/specs/)
