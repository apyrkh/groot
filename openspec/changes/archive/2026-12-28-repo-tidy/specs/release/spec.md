# Spec Delta

## MODIFIED Requirements

### Requirement: Clean package
The package SHALL be named `@apyrkh/groot`, with the one bin `groot`. `npm pack` SHALL contain only `dist`, the `grammars` folder, `package.json`, the README, the license file and `skills/groot/shell-instructions.md`. `package.json` SHALL have complete metadata (description, keywords, repository `apyrkh/groot`, homepage, bugs) and the version of the release. It SHALL NOT depend on an MCP SDK.

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run --json` runs after the build
- **THEN** no `bench`, `test`, `openspec` or `docs` path is listed, no `SKILL.md` and no `mcp-instructions.md`, and the tarball is named `apyrkh-groot-<version>.tgz`

#### Scenario: Version
- **WHEN** `groot --version` runs from the packed package
- **THEN** it prints the version of `package.json`
