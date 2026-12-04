## MODIFIED Requirements

### Requirement: Warming-up note
When a tool's request runs before the server is ready (the readiness cap was hit), the core SHALL give the tool a note in the form `(the language server was still loading after 8.2 s; the answer may be incomplete)` with the real elapsed seconds, so no answer is silently empty. In a process that stays alive (the MCP server), where the server goes on loading, the note SHALL be `(the language server was still loading after 8.2 s; the answer may be incomplete; repeat the command)`.

#### Scenario: Cap hit
- **WHEN** readiness hits its cap after 15.0 s and the tool still answers
- **THEN** the tool can append `(the language server was still loading after 15.0 s; the answer may be incomplete)` to its text, with `; repeat the command` before the bracket closes in the MCP server

### Requirement: Neutral argument spec
Each tool SHALL declare its arguments once, in one table: name, type (`string`, `number`, `boolean`, `string[]`), required flag, default, and limits. Arguments SHALL be validated against the table before the tool runs. The table SHALL hold no description text and no JSON schema SHALL be derived from it: an agent never sees these arguments, only the command line (see shell-command and mcp-server).

#### Scenario: Schema derived from the table
- **WHEN** a tool declares a required `file: string` and an optional `limit: number` with default 30
- **THEN** validation requires `file`, fills `limit` with 30 when it is not given, and no JSON schema of the tool is built or sent to a client

#### Scenario: Invalid arguments
- **WHEN** `run` gets a missing required argument or a value of the wrong type
- **THEN** it resolves to `isError: true` with a text that names the argument and the expected type, and the tool does not run
