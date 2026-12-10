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
Lint SHALL forbid `console.log` and SHALL forbid imports of `node:*` and use of `Bun.*` outside the runtime adapter.

#### Scenario: Console call in source
- **WHEN** `console.log` is used in `src/`
- **THEN** lint fails

#### Scenario: Node import outside the adapter
- **WHEN** a file outside the runtime adapter imports `node:fs`
- **THEN** lint fails

#### Scenario: MCP SDK import in the core
- **WHEN** `package.json` and the lint config are read
- **THEN** there is no `@modelcontextprotocol/*` dependency and no lint rule for it: no code can import an MCP SDK

### Requirement: CI on Bun and Node
CI SHALL run on pull requests and pushes to `main`. It SHALL run `bun run verify` on Bun, and the end-to-end tests and the core integration tests with Node as the runtime.

#### Scenario: Pull request
- **WHEN** a pull request is opened
- **THEN** the checks run on Bun, and the e2e and core integration tests run on a supported Node version

### Requirement: Repo runs groot on itself
The repo SHALL run the built `groot` command on itself: `CLAUDE.md` SHALL say how (`node dist/groot.js …`, or `groot` when it is on PATH, after `bun run verify`). The repo SHALL have no `.mcp.json`. No file SHALL hold a local absolute path or private data for this.

#### Scenario: Config is portable
- **WHEN** the repo is cloned
- **THEN** it has no `.mcp.json`, `CLAUDE.md` names `node dist/groot.js` as the way to run groot on the repo, and no file holds a local absolute path for it

### Requirement: Instructions block in CLAUDE.md
`CLAUDE.md` SHALL contain the text of `skills/groot/shell-instructions.md` (the repo runs the `groot` command on itself), and a test SHALL fail when the two differ.

#### Scenario: Instructions file changes
- **WHEN** `skills/groot/shell-instructions.md` changes and `CLAUDE.md` is not updated
- **THEN** `bun run verify` fails

### Requirement: Runtime adapter
`Bun.*` and `node:*` APIs SHALL be used only inside the runtime adapter. The adapter SHALL pick Bun or Node at startup. It SHALL also report the runtime version, and SHALL measure the RSS of the process tree under each of a list of process ids, with one read of the process table per call. On a system where it cannot read the process table, the RSS SHALL be unknown, not an error.

#### Scenario: Runtime detected
- **WHEN** `groot status` runs under Bun or Node
- **THEN** its header names the matching runtime and its version

#### Scenario: Tree RSS
- **WHEN** the RSS of a process with one child is measured on macOS or Linux
- **THEN** the result is the sum of the RSS of the process and its child, in bytes

#### Scenario: No process table
- **WHEN** the process table cannot be read (the `ps` command is missing or fails)
- **THEN** the RSS of every asked process is unknown, and no error is thrown
