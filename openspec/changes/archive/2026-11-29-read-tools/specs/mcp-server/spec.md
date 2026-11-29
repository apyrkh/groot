## RENAMED Requirements

- FROM: `### Requirement: Zero tools`
- TO: `### Requirement: Tool list comes from the core`

## MODIFIED Requirements

### Requirement: Tool list comes from the core
The server SHALL declare the tools capability and build the `tools/list` result from the core's tool table, with each input schema derived from the tool's argument spec. In this build the table holds `lsp_definition`, `lsp_hover` and `lsp_references`.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result lists the three read tools, each with a schema that has `file` and `line` as required properties

#### Scenario: Table drives the list
- **WHEN** the core's tool table holds a tool with an argument spec
- **THEN** `tools/list` returns that tool with the JSON schema derived from its argument spec
