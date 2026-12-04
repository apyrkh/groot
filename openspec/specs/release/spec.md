# release Specification

## Purpose
Release evidence and packaging for v0.1: benchmark scripts with committed results, a clean npm package, and a user README.

## Requirements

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

### Requirement: README for users
The README SHALL show install lines for Claude Code, a generic MCP config and bunx, the env vars, the tool list with example output, a short benchmark table with the method, a link to the raw data and the main caveat, and the main known limits. Full method, caveats and limits live in `docs/BENCHMARKS.md`.

#### Scenario: Install lines
- **WHEN** a user reads the README
- **THEN** it has `claude mcp add groot -- npx -y groot-mcp` and a JSON config

### Requirement: v0.2.0 release evidence
The repo SHALL record, per C7 bullet, whether it is met, not met or pending the user, with evidence, and SHALL keep the raw benchmark JSON committed.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** the overall ratio with schemas is 1.8x or more and the tool schemas total 1800 tokens or less

### Requirement: Version 0.2.1
`package.json` and every place that reports the server version SHALL say 0.2.1. It is v0.2.0 plus the D2 trust fixes, and it is the first npm publish.

#### Scenario: Server info
- **WHEN** a client calls `initialize`
- **THEN** `serverInfo.version` is 0.2.1

### Requirement: README for the command API
The README SHALL describe one API: the commands, once, with the two ways to send them (the `groot` command in a shell, the `groot` tool over MCP). It SHALL show the install lines for both ways, the shell form of the instructions block, the note on writes (the one `groot` tool also renames and moves, `--dry-run` previews, and the Codex CLI approval setting), the env vars and the main limits. Every number in it SHALL have been measured on the command API and SHALL appear in `docs/BENCHMARKS.md`; a number measured on the typed tools SHALL NOT be in the README. It SHALL hold a short list of what changed for a user of 0.6.0.

#### Scenario: No old tool names
- **WHEN** the tests run
- **THEN** a test fails when the README names an `lsp_…` tool or `symbol_brief` outside the "what changed" list

#### Scenario: Numbers
- **WHEN** a user reads a number in the README
- **THEN** the same number is in a section of `docs/BENCHMARKS.md` that is not marked as measured on the typed tools
