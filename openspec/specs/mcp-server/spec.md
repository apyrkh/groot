# mcp-server Specification

## Purpose
The groot-mcp process speaks MCP over stdio, can be started with `bunx` or `npx`, and keeps stdout clean for the protocol. It is a second way to send a groot command line: one tool, `groot`, runs every command and returns the text of the shell command; `groot_status` shows the server's state.

## Requirements

### Requirement: Start from the package bin
The package SHALL expose a `groot-mcp` bin that starts the MCP stdio server under both Bun and Node.

#### Scenario: Started with npx
- **WHEN** the built package is started with `npx groot-mcp` (Node)
- **THEN** the server runs and answers MCP `initialize`

#### Scenario: Started with bunx
- **WHEN** the built package is started with `bunx groot-mcp` (Bun)
- **THEN** the server runs and answers MCP `initialize`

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

### Requirement: Stdout is reserved for MCP
The process SHALL write only MCP JSON-RPC messages to stdout. All logs and `console.*` output SHALL go to stderr.

#### Scenario: Full session
- **WHEN** a session runs initialize, list tools, and shutdown
- **THEN** every line on stdout is a valid JSON-RPC message

#### Scenario: Stray console call
- **WHEN** code calls `console.log`, `console.info` or `console.debug` after startup
- **THEN** the text goes to stderr and nothing reaches stdout

### Requirement: Logger with levels
The logger SHALL write to stderr and honor `GROOT_LOG` with the values `error`, `info` (default) and `debug`.

#### Scenario: Default level
- **WHEN** `GROOT_LOG` is unset
- **THEN** `info` and `error` messages are written and `debug` messages are not

#### Scenario: Unknown value
- **WHEN** `GROOT_LOG` has an unknown value
- **THEN** the level falls back to `info`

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

### Requirement: Clean shutdown
The server SHALL exit when stdin closes or on SIGINT/SIGTERM. Before it exits, it SHALL dispose the core, so every language server gets `shutdown` and `exit` and no child process is left. The whole shutdown SHALL be capped at 5 s.

#### Scenario: Client closes stdin
- **WHEN** the client closes the server's stdin
- **THEN** the process exits with code 0

#### Scenario: Servers running at shutdown
- **WHEN** stdin closes while a language server is running
- **THEN** the language server process has exited before groot exits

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

### Requirement: Tool schema budget
The `tools/list` result (every tool's name, description and input schema, as JSON) SHALL be at most 1,800 tokens, counted with the o200k_base tokenizer as a proxy. Tool and argument descriptions SHALL be short: what the tool returns and what to pass, with no repeated text that the schema already shows (types, defaults, limits).

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test builds the `tools/list` result from the core's tool table, counts its tokens, and fails above 1,800

#### Scenario: New tool over budget
- **WHEN** a tool is added and the total goes above 1,800 tokens
- **THEN** `bun run verify` fails

### Requirement: Routing guide on every channel
The server SHALL send the routing guide as `instructions` in the `initialize` result. It SHALL also list a prompt named `groot_guide` (`prompts/get` returns the guide as one user message) and a resource `groot://guide` (`resources/read` returns the guide as `text/markdown`). All channels SHALL return the same text, from one source in the code.

#### Scenario: Instructions on initialize
- **WHEN** a client sends `initialize`
- **THEN** the result has `instructions` equal to the guide, and the `prompts` and `resources` capabilities

#### Scenario: Prompt and resource
- **WHEN** a client lists and reads the prompt and the resource
- **THEN** both are listed by name and URI, and both return the guide text
