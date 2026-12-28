# release Specification

## Purpose
Release evidence and packaging: benchmark scripts with committed results, a clean npm package, and a user README.

## Requirements

### Requirement: Release evidence
The repo SHALL hold repeatable scripts for the token benchmark and for the time of a shell call, outside the published package, and SHALL commit the raw benchmark results as JSON. The token benchmark SHALL also report the size of the instructions block, counted once per session.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs on a checkout with the fixtures
- **THEN** it prints a per-task table and writes the results JSON, and the same input gives the same token counts

#### Scenario: Schema size reported
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** it prints no tool schema size (groot has no tool schema), and it prints the tokens of the instructions block and writes them to the results JSON

### Requirement: Clean package
The package SHALL be named `@apyrkh/groot`, with the one bin `groot`. `npm pack` SHALL contain only `dist`, the `grammars` folder, `package.json`, the README, the license file and `skills/groot/shell-instructions.md`. `package.json` SHALL have complete metadata (description, keywords, repository `apyrkh/groot`, homepage, bugs) and the version of the release. It SHALL NOT depend on an MCP SDK.

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run --json` runs after the build
- **THEN** no `bench`, `test`, `openspec` or `docs` path is listed, no `SKILL.md` and no `mcp-instructions.md`, and the tarball is named `apyrkh-groot-<version>.tgz`

#### Scenario: Version
- **WHEN** `groot --version` runs from the packed package
- **THEN** it prints the version of `package.json`

### Requirement: README for the command API
The README SHALL describe one API: the `groot` command in a shell. It SHALL open with why people need groot (control over their code, fewer mistakes by their agent) and the languages, not with a list of commands; what groot is (a shell command backed by a real language server, one command line, short plain text) SHALL come below. It SHALL show the install lines (`npm i -g @apyrkh/groot` or `bun add -g @apyrkh/groot`, and `npx -y @apyrkh/groot …` or `bunx @apyrkh/groot …` with no install), the instructions block, the note on writes (`rename` and `mv` write files, `--dry-run` previews), the env vars and the main limits. It SHALL NOT show an MCP setup. Every number in it SHALL have been measured on the command API and SHALL appear in `docs/BENCHMARKS.md`; a number measured on the typed tools SHALL NOT be in the README. It SHALL say in one line that the package was named `groot-mcp` before 0.10.0.

#### Scenario: No old tool names
- **WHEN** the tests run
- **THEN** a test fails when the README names an `lsp_…` tool or `symbol_brief`

#### Scenario: No MCP setup
- **WHEN** a user reads the README
- **THEN** it has no `claude mcp add` line and no MCP config, and it has `npm i -g @apyrkh/groot`

#### Scenario: Numbers
- **WHEN** a user reads a number in the README
- **THEN** the same number is in a section of `docs/BENCHMARKS.md` that is not marked as measured on the typed tools
