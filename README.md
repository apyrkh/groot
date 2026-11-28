# groot-mcp

An MCP server that gives coding agents real code navigation: go to definition, find references, hover, diagnostics and rename. It runs real language servers under the hood and keeps the answers short, so the agent spends fewer tokens.

Works with any MCP client: Claude Code, Codex CLI, Gemini CLI, Cursor and others.

**Status:** early. Nothing to install yet. The first version (v0.1) will support TypeScript and JavaScript.

## Use

Once v0.1 is out:

```sh
claude mcp add groot -- npx -y groot-mcp
```

Other clients:

```json
{ "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
```

`bunx groot-mcp` works too.

## Develop

Open the repo in Claude Code and run `/dev`. It tells you what's next. Say yes, and it plans the item. You approve the plan with "go". Then it builds, reviews and merges the work, and moves on to the next item. It asks you only when it can't decide by itself.

You can also run the steps by hand: `/dev-build`, `/dev-ship`.

## Docs

- [Project context](docs/project-context.md): what we build, why, and in what order.
- [CLAUDE.md](CLAUDE.md): rules for agents working in this repo.
