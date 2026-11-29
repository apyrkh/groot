## ADDED Requirements

### Requirement: Engine that runs
The `engine` and `detail` in a server line SHALL be those of the engine that runs for that root, so after a fallback they name the fallback engine. While a server is still starting, the line SHALL name the engine groot is trying.

#### Scenario: tsgo on a TS 7 workspace
- **WHEN** tsgo serves `/Users/me/repo` with workspace TypeScript 7.0.2 and `lsp_definition` ran once
- **THEN** the line starts with `ts  ~/repo  tsgo · TS 7.0.2 (workspace) · ready`

#### Scenario: After a fallback
- **WHEN** tsgo failed to start and ts-ls serves the root
- **THEN** the line names `typescript-language-server`
