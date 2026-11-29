# release Specification

## Purpose
Release evidence and packaging for v0.1: benchmark scripts with committed results, a clean npm package, and a user README.

## Requirements

### Requirement: Release evidence
The repo SHALL hold repeatable scripts for warm latency and for the token benchmark, outside the published package, and SHALL commit the raw benchmark results as JSON.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs on a checkout with the fixtures
- **THEN** it prints a per-task table and writes the results JSON, and the same input gives the same token counts

### Requirement: Clean package
`npm pack` SHALL contain only `dist`, `package.json`, the README and the license file. `package.json` SHALL have version 0.1.0 and complete metadata.

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run --json` runs after the build
- **THEN** no `bench`, `test`, `spikes`, `openspec` or `docs` path is listed

### Requirement: README for users
The README SHALL show install lines for Claude Code, a generic MCP config and bunx, the env vars, the tool list with example output, a short benchmark table with the method, a link to the raw data and the main caveat, and the main known limits. Full method, caveats and limits live in `docs/BENCHMARKS.md`.

#### Scenario: Install lines
- **WHEN** a user reads the README
- **THEN** it has `claude mcp add groot -- npx -y groot-mcp` and a JSON config
