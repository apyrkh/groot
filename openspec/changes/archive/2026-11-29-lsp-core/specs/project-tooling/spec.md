## MODIFIED Requirements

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
CI SHALL run on pull requests and pushes to `main`. It SHALL run `bun run check` on Bun, and the end-to-end tests and the core integration tests with Node as the runtime.

#### Scenario: Pull request
- **WHEN** a pull request is opened
- **THEN** the checks run on Bun, and the e2e and core integration tests run on a supported Node version
