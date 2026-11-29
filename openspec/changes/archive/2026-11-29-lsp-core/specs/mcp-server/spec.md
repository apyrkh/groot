## MODIFIED Requirements

### Requirement: Zero tools
The server SHALL declare the tools capability and build the `tools/list` result from the core's tool table, with each input schema derived from the tool's argument spec. In this change the table is empty, so `tools/list` SHALL return an empty list.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result is a successful response with an empty `tools` array

#### Scenario: Table drives the list
- **WHEN** the front-end is built in a test with a one-tool table
- **THEN** `tools/list` returns that tool with the JSON schema derived from its argument spec

### Requirement: Clean shutdown
The server SHALL exit when stdin closes or on SIGINT/SIGTERM. Before it exits, it SHALL dispose the core, so every language server gets `shutdown` and `exit` and no child process is left. The whole shutdown SHALL be capped at 5 s.

#### Scenario: Client closes stdin
- **WHEN** the client closes the server's stdin
- **THEN** the process exits with code 0

#### Scenario: Servers running at shutdown
- **WHEN** stdin closes while a language server is running
- **THEN** the language server process has exited before groot exits

## ADDED Requirements

### Requirement: Tool calls go through the core
`tools/call` SHALL call the core's `run` with the tool name, the arguments, the resolved root and the request's cancel signal, and SHALL map `{ text, isError }` to one text content item and the `isError` flag.

#### Scenario: Unknown tool over MCP
- **WHEN** a client calls `tools/call` with an unknown tool name
- **THEN** the response is a successful result with `isError: true` and one text item that names the tool

### Requirement: Workspace root from the front-end
The MCP front-end SHALL resolve the root: the first `file://` root from MCP `roots/list` if the client declares the roots capability, otherwise the process working directory. It SHALL refresh the cached roots on `notifications/roots/list_changed`.

#### Scenario: Client without roots
- **WHEN** the client does not declare the roots capability
- **THEN** tool calls get the process working directory as root

#### Scenario: Client with roots
- **WHEN** the client declares roots and lists `file:///repo`
- **THEN** tool calls get `/repo` as root
