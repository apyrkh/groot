# tool-core Specification

## Purpose
The tool core is the one entry point for every groot tool. It knows nothing about a front end. One core serves one command: it starts the language servers that the command needs and stops them at its end.

## Requirements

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

### Requirement: Neutral argument spec
Each tool SHALL declare its arguments once, in one table: name, type (`string`, `number`, `boolean`, `string[]`), required flag, default, and limits. Arguments SHALL be validated against the table before the tool runs. The table SHALL hold no description text and no JSON schema SHALL be derived from it: an agent never sees these arguments, only the command line (see shell-command).

#### Scenario: Defaults from the table
- **WHEN** a tool declares a required `file: string` and an optional `limit: number` with default 30
- **THEN** validation requires `file`, fills `limit` with 30 when it is not given, and no JSON schema of the tool is built

#### Scenario: Invalid arguments
- **WHEN** `run` gets a missing required argument or a value of the wrong type
- **THEN** it resolves to `isError: true` with a text that names the argument and the expected type, and the tool does not run

### Requirement: Explicit workspace root
The workspace root SHALL be passed on every `run` call. The core SHALL NOT read the process working directory, environment-based roots, or MCP `roots`.

#### Scenario: Root comes from the caller
- **WHEN** two calls pass different roots
- **THEN** each call uses the root it was given, and the process working directory is not read

#### Scenario: Scan guard
- **WHEN** the test suite runs
- **THEN** a test fails if core, LSP or provider source reads the working directory

### Requirement: Cancellation
When the caller's `signal` aborts, the core SHALL stop waiting, send `$/cancelRequest` for any LSP request in flight, and resolve to `isError: true` with a short "cancelled" text. A tool MAY mark a phase as uncancellable (`ctx.uncancellable`, used for the disk write of `rename` and `mv`). A cancel before that phase SHALL still cancel. A cancel during it SHALL wait for the phase to end, and `run` SHALL resolve to the tool's own result. The shield is per call: it never holds back the cancel of another call.

#### Scenario: Abort during a request
- **WHEN** the signal aborts while an LSP request is pending
- **THEN** the server receives `$/cancelRequest` for that request id and `run` resolves with a "cancelled" error

#### Scenario: Abort during an uncancellable phase
- **WHEN** the signal aborts while a tool is inside `ctx.uncancellable`
- **THEN** the phase runs to its end and `run` resolves with the tool's result, not "cancelled"

### Requirement: Injected dependencies
The core SHALL get its logger, runtime adapter, providers and timing settings as arguments when it is created. It SHALL NOT use module-level state, so two core instances in one process are independent.

#### Scenario: Two instances
- **WHEN** two core instances are created with different loggers and the same root
- **THEN** each one starts its own servers and logs only to its own logger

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

### Requirement: Readiness level of a tool
Each tool SHALL have a readiness level: `project` (the default) or `file`. A tool that starts no server needs none. For a `project` tool, `server(file)` SHALL wait for readiness as today. For a `file` tool, `server(file)` SHALL open or sync the file and return without the readiness wait and without a warming note. `workspaces()` and the dependents step SHALL always wait as `project`.

`outline` SHALL be the only `file` tool. Every other tool that uses a server SHALL be `project`.

#### Scenario: Outline on a loading server
- **WHEN** `outline` is called on a server that is not ready (its readiness would only come after the cap)
- **THEN** the server gets the `documentSymbol` request right after the open, and the answer comes with no wait and no warming note

#### Scenario: Definition on a loading server
- **WHEN** `def` is called on the same server
- **THEN** it waits for readiness up to the cap, as before

### Requirement: Repeat after an engine switch
When the engine of a server that a call uses is switched during the call (see ts-provider "Engine choice"), the core SHALL run the operation once more on the new engine and return only that answer, also when the first run gave one. A run whose engine was switched SHALL NOT start its write: its edits may be of two engines. The core SHALL NOT repeat when the write of files has started: then the first result stands. A repeat SHALL start from a clean state: folders that the first run made are removed. No text SHALL tell the user to run the command again because of a switch.

#### Scenario: Repo that mixes TypeScript 6 and 7 configs
- **WHEN** one package has a config with an option that TypeScript 7 removed, the others are modern, and `groot refs`, `def`, `brief` or `rename` of a symbol used in all of them runs
- **THEN** the first call gives the complete answer from `typescript-language-server`

#### Scenario: Switch before the write
- **WHEN** the switch comes after a real rename started and before it writes
- **THEN** nothing of the first run is written, and the second run writes all places

#### Scenario: Switch during the write
- **WHEN** the switch comes after a rename started to write
- **THEN** the files are written once, and the answer is that of the first run

### Requirement: Text of a file
Every text that the core reads from disk SHALL be decoded by its byte order mark: UTF-16 (both byte orders) or UTF-8, and UTF-8 without a mark. A file that is not UTF-8 SHALL still be refused for a write.

#### Scenario: Uses in a UTF-16 file
- **WHEN** a UTF-16 source file with a byte order mark imports and uses `widget`
- **THEN** `groot refs widget` lists both uses with their source lines, and `groot rename widget w` writes nothing and names the file

### Requirement: Operation names
The operations of the core SHALL have the names of the commands: `def`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv` and `status`. `impl` is the operation `def` with a kind; `at` and `grep` use `outline`.

#### Scenario: No old names
- **WHEN** the tests run
- **THEN** a test fails when a file in `src/` holds `lsp_`, `symbol_brief` or `groot_status`
