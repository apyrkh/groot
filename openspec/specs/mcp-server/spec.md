# mcp-server Specification

## Purpose
The groot-mcp process speaks MCP over stdio, can be started with `bunx` or `npx`, and keeps stdout clean for the protocol.

## Requirements

### Requirement: Start from the package bin
The package SHALL expose a `groot-mcp` bin that starts the MCP stdio server under both Bun and Node.

#### Scenario: Started with npx
- **WHEN** the built package is started with `npx groot-mcp` (Node)
- **THEN** the server runs and answers MCP `initialize`

#### Scenario: Started with bunx
- **WHEN** the built package is started with `bunx groot-mcp` (Bun)
- **THEN** the server runs and answers MCP `initialize`

### Requirement: Zero tools
The server SHALL declare the tools capability and return an empty list for `tools/list`.

#### Scenario: Client lists tools
- **WHEN** an MCP client initializes and calls `tools/list`
- **THEN** the result is a successful response with an empty `tools` array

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
`Bun.*` and `node:*` APIs SHALL be used only inside the runtime adapter. The adapter SHALL pick Bun or Node at startup.

#### Scenario: Runtime detected
- **WHEN** the server starts under Bun or Node
- **THEN** the adapter reports the matching runtime name, and it is logged at `info` level on stderr

### Requirement: Clean shutdown
The server SHALL exit when stdin closes or on SIGINT/SIGTERM.

#### Scenario: Client closes stdin
- **WHEN** the client closes the server's stdin
- **THEN** the process exits with code 0
