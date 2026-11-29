## MODIFIED Requirements

### Requirement: Tool list comes from the core
The server SHALL declare the tools capability and build the `tools/list` result from the core's tool table, with each input schema derived from the tool's argument spec. In this build the table holds `lsp_definition`, `lsp_hover`, `lsp_references`, `lsp_diagnostics`, `lsp_rename` and `groot_status`.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result lists the six tools; the three read tools and `lsp_rename` have `file` and `line` as required properties, `lsp_rename` also `newName`, `lsp_diagnostics` has `files`, and `groot_status` has no properties

#### Scenario: Table drives the list
- **WHEN** the core's tool table holds a tool with an argument spec
- **THEN** `tools/list` returns that tool with the JSON schema derived from its argument spec

### Requirement: Runtime adapter
`Bun.*` and `node:*` APIs SHALL be used only inside the runtime adapter. The adapter SHALL pick Bun or Node at startup. It SHALL also report the runtime version, and SHALL measure the RSS of the process tree under each of a list of process ids, with one read of the process table per call. On a system where it cannot read the process table, the RSS SHALL be unknown, not an error.

#### Scenario: Runtime detected
- **WHEN** the server starts under Bun or Node
- **THEN** the adapter reports the matching runtime name and version, and the name is logged at `info` level on stderr

#### Scenario: Tree RSS
- **WHEN** the RSS of a process with one child is measured on macOS or Linux
- **THEN** the result is the sum of the RSS of the process and its child, in bytes

#### Scenario: No process table
- **WHEN** the process table cannot be read (the `ps` command is missing or fails)
- **THEN** the RSS of every asked process is unknown, and no error is thrown
