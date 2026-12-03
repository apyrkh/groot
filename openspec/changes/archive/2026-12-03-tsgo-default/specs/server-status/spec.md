## ADDED Requirements

### Requirement: Diagnostics server line
A server that a provider starts only for diagnostics of a root SHALL have its own line in `groot_status`, with the word `diagnostics` right after the engine name, and the same fields as any server line. The line of the server that serves the root SHALL not change.

#### Scenario: Two servers for one root
- **WHEN** tsgo serves `/Users/me/repo` (workspace TypeScript 6.0.3) and `lsp_diagnostics` ran once
- **THEN** one line starts with `ts  ~/repo  tsgo · TS 7.0.2 (bundled)` and another with `ts  ~/repo  typescript-language-server · diagnostics · TS 6.0.3 (workspace)`
