## ADDED Requirements

### Requirement: Import fixes on a TS 6 workspace
On a workspace whose TypeScript is below 7, `lsp_fix_imports` SHALL take the errors and the code actions of a call from the same server that answers `lsp_diagnostics` there (`typescript-language-server` with the workspace TypeScript), never from tsgo, so it adds imports only for errors the project's own `tsc` reports.

#### Scenario: Served by the ts-ls server
- **WHEN** `lsp_fix_imports` runs on a TS 6 workspace that tsgo serves
- **THEN** the imports are added and removed with the file's 2-space indent, and `groot_status` lists `typescript-language-server · diagnostics` with the fixed files open

### Requirement: Import style on tsgo
Before tsgo's code actions for a file, groot SHALL tell tsgo the style of that file: its indent and whether its import lines end with semicolons. An added or removed import SHALL keep that style.

#### Scenario: Two styles in one call
- **WHEN** `lsp_fix_imports` adds and removes imports on a TS 7 workspace in a 2-space file without semicolons and in a 4-space file with semicolons
- **THEN** each file keeps its indent and its semicolon style

#### Scenario: Parallel calls
- **WHEN** several `lsp_fix_imports` calls on files with different styles run at the same time on one tsgo server
- **THEN** the style notice and the code-action request of one file run one at a time per server, so each file keeps its own style
