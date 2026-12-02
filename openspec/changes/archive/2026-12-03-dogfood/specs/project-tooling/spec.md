## ADDED Requirements

### Requirement: Repo runs groot on itself
The repo SHALL have a project `.mcp.json` that starts the built server (`node dist/cli.js`) with a relative path and no local absolute paths or private data.

#### Scenario: Config is portable
- **WHEN** `.mcp.json` is read on any clone
- **THEN** it holds only relative paths and no user-specific values

### Requirement: Instructions block in CLAUDE.md
`CLAUDE.md` SHALL contain the text of `skills/groot/agent-instructions.md`, and a test SHALL fail when the two differ.

#### Scenario: Instructions file changes
- **WHEN** `skills/groot/agent-instructions.md` changes and `CLAUDE.md` is not updated
- **THEN** `bun run verify` fails
