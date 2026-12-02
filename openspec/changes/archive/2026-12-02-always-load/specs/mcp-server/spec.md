## MODIFIED Requirements

### Requirement: Tool list comes from the core
The server SHALL declare the tools capability and build the `tools/list` result from the core's tool table, with each input schema derived from the tool's argument spec. In this build the table holds `lsp_definition`, `lsp_hover`, `lsp_references`, `symbol_brief`, `lsp_diagnostics`, `lsp_rename`, `outline`, `lsp_workspace_symbol` and `groot_status`. A tool that is marked always-load in the table SHALL carry `_meta` with `"anthropic/alwaysLoad": true` in the list; `lsp_rename` and `lsp_references` are marked, and no other tool has the key.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result lists the nine tools; the three read tools, `symbol_brief` and `lsp_rename` have `file` and `line` as required properties, `lsp_definition` also has optional `kind` (enum, default `definition`), `offset` and `body` (boolean, default false), `symbol_brief` also has `body`, `lsp_rename` also `newName`, `lsp_diagnostics` has `files`, `outline` has `file` and `depth`, `lsp_workspace_symbol` has `query` (required) and `limit`, and `groot_status` has no properties

#### Scenario: Table drives the list
- **WHEN** the core's tool table holds a tool with an argument spec
- **THEN** `tools/list` returns that tool with the JSON schema derived from its argument spec

#### Scenario: Always-load marks
- **WHEN** a client calls `tools/list`
- **THEN** `lsp_rename` and `lsp_references` have `_meta["anthropic/alwaysLoad"] === true` and the other seven tools have no `_meta`
