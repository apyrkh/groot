# project-tooling Specification

## Purpose
One command checks the whole repo, and CI runs the same checks on both supported runtimes.

## Requirements

### Requirement: Single check command
`bun run check` SHALL run typecheck, lint and tests, and fail if any of them fails.

#### Scenario: Clean repo
- **WHEN** `bun run check` runs on a clean checkout after `bun install`
- **THEN** it exits with code 0

### Requirement: Strict TypeScript
The project SHALL compile with `strict` enabled and no emit during typecheck.

#### Scenario: Type error
- **WHEN** source code has a type error
- **THEN** `bun run check` fails

### Requirement: Runtime rules enforced by lint
Lint SHALL forbid `console.log` and SHALL forbid imports of `node:*` and use of `Bun.*` outside the runtime adapter.

#### Scenario: Console call in source
- **WHEN** `console.log` is used in `src/`
- **THEN** lint fails

#### Scenario: Node import outside the adapter
- **WHEN** a file outside the runtime adapter imports `node:fs`
- **THEN** lint fails

### Requirement: CI on Bun and Node
CI SHALL run on pull requests and pushes to `main`. It SHALL run `bun run check` on Bun, and the end-to-end tests with Node as the server runtime.

#### Scenario: Pull request
- **WHEN** a pull request is opened
- **THEN** the checks run on Bun and the e2e job runs on a supported Node version
