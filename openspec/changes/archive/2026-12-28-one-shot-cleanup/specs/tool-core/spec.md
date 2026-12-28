# Spec Delta

## MODIFIED Requirements

### Requirement: Neutral argument spec
Each tool SHALL declare its arguments once, in one table: name, type (`string`, `number`, `boolean`, `string[]`), required flag, default, and limits. Arguments SHALL be validated against the table before the tool runs. The table SHALL hold no description text and no JSON schema SHALL be derived from it: an agent never sees these arguments, only the command line (see shell-command).

#### Scenario: Schema derived from the table
- **WHEN** a tool declares a required `file: string` and an optional `limit: number` with default 30
- **THEN** validation requires `file`, fills `limit` with 30 when it is not given, and no JSON schema of the tool is built or sent to a client

#### Scenario: Invalid arguments
- **WHEN** `run` gets a missing required argument or a value of the wrong type
- **THEN** it resolves to `isError: true` with a text that names the argument and the expected type, and the tool does not run

### Requirement: Warming-up note
When a tool's request runs before the server is ready (the readiness cap was hit), the core SHALL give the tool a note in the form `(the language server was still loading after 8.2 s; the answer may be incomplete)` with the real elapsed seconds, so no answer is silently empty. The note SHALL NOT say to repeat the command: a repeat starts a new server.

#### Scenario: Cap hit
- **WHEN** readiness hits its cap after 15.0 s and the tool still answers
- **THEN** the tool can append `(the language server was still loading after 15.0 s; the answer may be incomplete)` to its text

### Requirement: Workspace servers without a file
The tool context SHALL offer `workspaces()` for tools that have no file. For each provider that has source files under the root (one walk of the root, bounded like the dependents scan) it SHALL start or reuse the server of the root, open the files the warm-up needs (see `workspace-symbol`), wait for readiness and return the handle, the provider, the warm-up result and a warming time when readiness hit its cap. A provider that fails to start SHALL be skipped with a log line while another succeeded; if none succeeded, the error SHALL be thrown. The servers SHALL stay up until the command ends, like those of `server(file)`.

#### Scenario: One language
- **WHEN** the root has only TypeScript files
- **THEN** the call returns one server, ready, with the warm-up done

#### Scenario: No files
- **WHEN** no provider has a source file under the root
- **THEN** the call returns an empty list and starts no server
