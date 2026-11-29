## ADDED Requirements

### Requirement: Status name and detail
Each TS engine SHALL give a display name for `groot_status`: `typescript-language-server` or `vtsls`. After it is prepared, it SHALL give a status detail `TS <version> (<source>)`, with the TypeScript it chose and where it came from: `workspace` or `bundled`. The detail SHALL come from groot's own TypeScript choice, not from `$/typescriptVersion`: groot always passes the TypeScript path, so the engine's own notice would name it as a user setting.

#### Scenario: Workspace TypeScript
- **WHEN** the workspace has `typescript` 6.0.3 with `tsserver.js`
- **THEN** the engine's status detail is `TS 6.0.3 (workspace)`

#### Scenario: Bundled fallback
- **WHEN** the workspace has `typescript` 7 or no `typescript`
- **THEN** the status detail names the bundled version with source `bundled`
