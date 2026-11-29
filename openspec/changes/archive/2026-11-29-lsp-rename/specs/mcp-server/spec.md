## MODIFIED Requirements

### Requirement: Tool list comes from the core
The server SHALL declare the tools capability and build the `tools/list` result from the core's tool table, with each input schema derived from the tool's argument spec. In this build the table holds `lsp_definition`, `lsp_hover`, `lsp_references`, `lsp_diagnostics` and `lsp_rename`.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result lists the five tools; the three read tools and `lsp_rename` have `file` and `line` as required properties, `lsp_rename` also `newName`, and `lsp_diagnostics` has `files`

#### Scenario: Table drives the list
- **WHEN** the core's tool table holds a tool with an argument spec
- **THEN** `tools/list` returns that tool with the JSON schema derived from its argument spec
