## REMOVED Requirements

### Requirement: Dependents before references
**Reason**: Its two Python scenarios and the pointer to py-provider are gone: Python and Java support is removed by the owner's decision on 2026-12-05.
**Migration**: See "Dependents before references (TS)".

### Requirement: Library definitions
**Reason**: The engine hook `externalSource` only served jdtls (`jdt://` class files) and is removed with Python and Java support, by the owner's decision on 2026-12-05.
**Migration**: See "Non-file definition targets": such a target is shown as its URI.

## ADDED Requirements

### Requirement: Dependents before references (TS)
`lsp_references` SHALL open one file per dependent project (see lifecycle) and wait for readiness before it queries. It SHALL repeat the query until two answers have the same count (at most 3 extra tries) when files were opened or the first answer was empty. When the first readiness wait hit its cap, or there is no identifier at the position, it SHALL skip this step and not wait again. Groups with a project config SHALL be picked before isolated files (see ts-provider). Open isolated files that use the name SHALL be touched before new files open, and new files SHALL open only while they and those files fit the open-file limit minus 2 (room for the call's own files), so no needed document is closed. When files that use the name lie in projects that are not loaded after the step (cut by the dependents cap of the process or the open-file limit), the answer SHALL end with `not searched: <file> — N mentions` lines (at most 5, one per unloaded project; comments and strings count, so the word is "mentions") and one line with the rest count and the way on: `search these files as text`. In a process that stays alive (the MCP server), where a repeat loads more, that line SHALL start with the clause `repeat the command to load them, <N> more calls; or ` (the dependents cap per call decides N); the clause SHALL be left out when the files that must stay open cannot all fit at once (the open isolated files that use the name plus one per unloaded group, more than the open-file limit minus 2), and in a one-shot process. Files that mention the name and have no result in loaded projects are not listed: on medium repos they are mostly comments or other symbols with the same name (measured on hono: 2 to 41 such files per query, all false alarms).

#### Scenario: Monorepo
- **WHEN** references are asked for a symbol of `core` on a cold server
- **THEN** the uses in `app-a`, `app-b` and the `app-b` test file are all returned

### Requirement: Non-file definition targets
When a definition target of `lsp_definition` or `symbol_brief` is not a `file:` URI, the target SHALL be shown as its URI, with no source line. Tool code SHALL NOT know the URI scheme.

#### Scenario: Non-file URI
- **WHEN** an engine returns a non-file URI for a definition
- **THEN** the URI is shown as is, with no source line
