## MODIFIED Requirements

### Requirement: Release evidence
The repo SHALL hold repeatable scripts for warm latency and for the token benchmark, outside the published package, and SHALL commit the raw benchmark results as JSON. The token benchmark SHALL also report the size of the tool schema (`tools/list`) with its 250-token budget and the size of the server `instructions`, and SHALL exit with an error when the schema is over the budget.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs on a checkout with the fixtures
- **THEN** it prints a per-task table and writes the results JSON, and the same input gives the same token counts

#### Scenario: Schema size reported
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** it prints the schema tokens next to the 250 budget and the instructions tokens, writes them to the results JSON, and exits with an error when the schema is over the budget

### Requirement: Clean package
`npm pack` SHALL contain only `dist`, `package.json`, the README, the license file, `skills/groot/shell-instructions.md` and `skills/groot/mcp-instructions.md`. `package.json` SHALL have complete metadata and the version of the current release.

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run --json` runs after the build
- **THEN** no `bench`, `test`, `spikes`, `openspec` or `docs` path is listed, and no `SKILL.md`

## ADDED Requirements

### Requirement: README for the command API
The README SHALL describe one API: the commands, once, with the two ways to send them (the `groot` command in a shell, the `groot` tool over MCP). It SHALL show the install lines for both ways, the shell form of the instructions block, the note on writes (the one `groot` tool also renames and moves, `--dry-run` previews, and the Codex CLI approval setting), the env vars and the main limits. Every number in it SHALL have been measured on the command API and SHALL appear in `docs/BENCHMARKS.md`; a number measured on the typed tools SHALL NOT be in the README. It SHALL hold a short list of what changed for a user of 0.6.0.

#### Scenario: No old tool names
- **WHEN** the tests run
- **THEN** a test fails when the README names an `lsp_…` tool or `symbol_brief` outside the "what changed" list

#### Scenario: Numbers
- **WHEN** a user reads a number in the README
- **THEN** the same number is in a section of `docs/BENCHMARKS.md` that is not marked as measured on the typed tools

## REMOVED Requirements

### Requirement: SKILL.md in the package
**Reason**: `SKILL.md`, the `groot_guide` prompt and the `groot://guide` resource are removed (see agent-guide).
**Migration**: Use the server `instructions`, or paste the output of `groot instructions` or `groot instructions --mcp`.

### Requirement: README for v0.2
**Reason**: It asks for the nine typed tools, the guide and `SKILL.md`, and for A/B results that were measured on the typed tools.
**Migration**: See "README for the command API".
