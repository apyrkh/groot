# project-tooling Specification

## Purpose
One command checks the whole repo, and CI runs the same checks on both supported runtimes.

## Requirements

### Requirement: Single check command
`bun run verify` SHALL run typecheck (`bun check`), lint and tests, and fail if any of them fails.

#### Scenario: Clean repo
- **WHEN** `bun run verify` runs on a clean checkout after `bun install`
- **THEN** it exits with code 0

### Requirement: Strict TypeScript
The project SHALL compile with `strict` enabled and no emit during typecheck.

#### Scenario: Type error
- **WHEN** source code has a type error
- **THEN** `bun run verify` fails

### Requirement: Runtime rules enforced by lint
Lint SHALL forbid `console.log` and SHALL forbid imports of `node:*` and use of `Bun.*` outside the runtime adapter. Lint SHALL also forbid imports of `@modelcontextprotocol/*` outside the MCP front-end and the CLI entry.

#### Scenario: Console call in source
- **WHEN** `console.log` is used in `src/`
- **THEN** lint fails

#### Scenario: Node import outside the adapter
- **WHEN** a file outside the runtime adapter imports `node:fs`
- **THEN** lint fails

#### Scenario: MCP SDK import in the core
- **WHEN** a file in the core, LSP or provider code imports `@modelcontextprotocol/sdk`
- **THEN** lint fails

### Requirement: CI on Bun and Node
CI SHALL run on pull requests and pushes to `main`. It SHALL run `bun run verify` on Bun, and the end-to-end tests and the core integration tests with Node as the runtime. A separate job SHALL run the Java tests with a JDK 25, a pinned jdtls release and `GROOT_TEST_JAVA=1`, with the Maven cache kept between runs.

#### Scenario: Pull request
- **WHEN** a pull request is opened
- **THEN** the checks run on Bun, the e2e and core integration tests run on a supported Node version, and the Java tests run with jdtls

### Requirement: Repo runs groot on itself
The repo SHALL have a project `.mcp.json` that starts the built server (`node dist/cli.js`) with a relative path and no local absolute paths or private data.

#### Scenario: Config is portable
- **WHEN** `.mcp.json` is read on any clone
- **THEN** it holds only relative paths and no user-specific values

### Requirement: Instructions block in CLAUDE.md
`CLAUDE.md` SHALL contain the text of `skills/groot/mcp-instructions.md` (the repo runs groot on itself through MCP), and a test SHALL fail when the two differ.

#### Scenario: Instructions file changes
- **WHEN** `skills/groot/mcp-instructions.md` changes and `CLAUDE.md` is not updated
- **THEN** `bun run verify` fails
