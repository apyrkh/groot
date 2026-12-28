# Spec Delta

## MODIFIED Requirements

### Requirement: Single check command
`bun run verify` SHALL run the build, the typecheck (`bun check`), lint, the format check and the tests, and fail if any of them fails.

#### Scenario: Clean repo
- **WHEN** `bun run verify` runs on a clean checkout after `bun install`
- **THEN** it exits with code 0

#### Scenario: Format
- **WHEN** a source file is not formatted
- **THEN** `bun run verify` fails
