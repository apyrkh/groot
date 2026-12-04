## MODIFIED Requirements

### Requirement: Instructions block in CLAUDE.md
`CLAUDE.md` SHALL contain the text of `skills/groot/mcp-instructions.md` (the repo runs groot on itself through MCP), and a test SHALL fail when the two differ.

#### Scenario: Instructions file changes
- **WHEN** `skills/groot/mcp-instructions.md` changes and `CLAUDE.md` is not updated
- **THEN** `bun run verify` fails
