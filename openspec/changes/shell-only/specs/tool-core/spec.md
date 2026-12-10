## MODIFIED Requirements

### Requirement: Transport-agnostic run contract
The core SHALL expose `run(name, args, { root, signal })` that resolves to `{ text, isError }`. It SHALL NOT throw or reject for tool, argument, server or cancel errors; it SHALL return them as `isError: true` with a one- or two-line text.

#### Scenario: Unknown tool
- **WHEN** `run` is called with a name that is not in the tool table
- **THEN** it resolves to `isError: true` with a text that names the tool and lists the known tools (or says there are none)

#### Scenario: Tool throws
- **WHEN** a tool implementation throws an error
- **THEN** `run` resolves to `isError: true` with the error message and the error is logged on stderr

#### Scenario: No MCP types in the core
- **WHEN** `package.json` is read
- **THEN** it has no MCP SDK dependency, so no core, LSP or provider file can import one

### Requirement: Warming-up note
When a tool's request runs before the server is ready (the readiness cap was hit), the core SHALL give the tool a note in the form `(the language server was still loading after 8.2 s; the answer may be incomplete)` with the real elapsed seconds, so no answer is silently empty. In a long-lived core (not one-shot; no front end runs one), where the server goes on loading, the note SHALL be `(the language server was still loading after 8.2 s; the answer may be incomplete; repeat the command)`.

#### Scenario: Cap hit
- **WHEN** readiness hits its cap after 15.0 s and the tool still answers
- **THEN** the tool can append `(the language server was still loading after 15.0 s; the answer may be incomplete)` to its text, with `; repeat the command` before the bracket closes in a long-lived core
