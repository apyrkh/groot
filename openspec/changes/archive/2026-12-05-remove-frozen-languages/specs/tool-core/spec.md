## ADDED Requirements

### Requirement: Readiness level of a tool
Each tool SHALL have a readiness level: `project` (the default) or `file`. A tool that starts no server needs none. For a `project` tool, `server(file)` SHALL wait for readiness as today. For a `file` tool, `server(file)` SHALL open or sync the file and return without the readiness wait and without a warming note. `workspaces()` and the dependents step SHALL always wait as `project`.

`outline` SHALL be the only `file` tool. Every other tool that uses a server SHALL be `project`.

#### Scenario: Outline on a loading server
- **WHEN** `outline` is called on a server that is not ready (its readiness would only come after the cap)
- **THEN** the server gets the `documentSymbol` request right after the open, and the answer comes with no wait and no warming note

#### Scenario: Definition on a loading server
- **WHEN** `lsp_definition` is called on the same server
- **THEN** it waits for readiness up to the cap, as before

## REMOVED Requirements

### Requirement: Readiness level per tool
**Reason**: Python and Java are removed by the owner's decision on 2026-12-05. The ready-signal strategy and the importing state served only Java; a MODIFIED block cannot drop scenarios, so the requirement is removed and added again as "Readiness level of a tool".
**Migration**: See "Readiness level of a tool": the same levels without the importing exception.
