# lsp-lifecycle Specification

## Purpose
Language servers start on demand, are really ready before they answer, recover from one crash, and never outlive groot. This covers the lifecycle part of A5 and the registry from A3.

## Requirements

### Requirement: Registry key
Servers SHALL be keyed by `(realpath of the workspace root, languageId)`. A file outside the given root SHALL get its own key: its git top-level directory, or else the nearest directory with one of the provider's root markers. A file whose extension no provider claims SHALL give `no provider for .<ext> (supported: <list>)`.

#### Scenario: Symlinked root
- **WHEN** two calls use a root and a symlink to the same root
- **THEN** both use one server

#### Scenario: File outside the root
- **WHEN** a call names a file in another git repo
- **THEN** a separate server is started with that repo's top-level directory as its root

#### Scenario: Unsupported extension
- **WHEN** a call names `main.py`
- **THEN** the result is an error `no provider for .py (supported: ...)` and no server starts

### Requirement: Lazy start
No server SHALL start at MCP initialize or core creation. A server SHALL start on the first call that needs its key. Concurrent first calls for one key SHALL share one start.

#### Scenario: Nothing at init
- **WHEN** the core is created and no tool call needs a server
- **THEN** no child process is spawned

#### Scenario: Concurrent first calls
- **WHEN** two calls for the same key arrive before the server is up
- **THEN** exactly one child process is spawned

### Requirement: Initialize handshake
Start SHALL send `initialize` with the root as `rootUri` and the only workspace folder, the provider's `initializationOptions`, and client capabilities that include `window.workDoneProgress` and UTF-16 positions. Then it SHALL send `initialized`. Server capabilities SHALL be parsed into plain values, accepting both number and object forms where LSP allows both. Server-to-client requests (`window/workDoneProgress/create`, `workspace/configuration`, `client/registerCapability`, `workspace/workspaceFolders`) SHALL get valid answers; unknown ones SHALL get a "method not found" error.

#### Scenario: Object-form sync capability
- **WHEN** the server returns `textDocumentSync` as an object
- **THEN** the parsed sync kind is read from its `change` field and start succeeds

#### Scenario: Configuration request
- **WHEN** the server sends `workspace/configuration`
- **THEN** groot answers with the engine's settings for each requested section, in order

### Requirement: Readiness
A server SHALL count as ready when at least one `$/progress` token began, every begun token has ended, and 500 ms passed with no progress message. A server that sends no progress SHALL count as ready 500 ms after its first `publishDiagnostics` for an opened document. The wait SHALL be capped at 15 s; after the cap, the call goes on in a "warming" state with the elapsed time. A new progress begin after ready SHALL make the server not ready again until the rule holds again.

#### Scenario: Many progress tokens
- **WHEN** the server begins three progress tokens and ends them at 1.0 s, 1.4 s and 2.0 s
- **THEN** readiness is reached at about 2.5 s, not at 1.0 s

#### Scenario: Token never ends
- **WHEN** a progress token never ends
- **THEN** the wait ends at 15 s in the warming state with the elapsed time

#### Scenario: No progress support
- **WHEN** the server sends no progress and publishes diagnostics for the opened file at 300 ms
- **THEN** readiness is reached at about 800 ms

#### Scenario: Real engine
- **WHEN** `typescript-language-server` starts on a fixture workspace and a file is opened
- **THEN** readiness is reached before the cap and a definition request returns the correct location

### Requirement: Open dependent projects
Before a cross-project query, the core SHALL offer one step that scans the server's root for a whole-word identifier in the provider's file types (skipping the provider's ignored directories), groups the matching files by the provider's project key, opens one file per group that has no open document yet (capped at 12), and then waits for readiness again. It SHALL report how many files it opened and whether the cap cut the list.

#### Scenario: Monorepo references
- **WHEN** a symbol in one package of the monorepo fixture is used in two other packages and the step runs before `references`
- **THEN** one file from each using package is opened and `references` returns the uses in all packages

#### Scenario: Already open
- **WHEN** every matching project already has an open document
- **THEN** no file is opened and no extra readiness wait happens

#### Scenario: Cap
- **WHEN** more than 12 projects match
- **THEN** 12 files are opened and the result says the list was capped

### Requirement: Idle shutdown
A server with no call for 10 minutes SHALL be shut down. A server with a call in flight SHALL NOT be shut down. The next call after an idle shutdown SHALL start a new server.

#### Scenario: Idle
- **WHEN** no call uses a server for the idle time
- **THEN** it gets `shutdown` and `exit` and its process ends

### Requirement: Shutdown and dispose
`dispose()` SHALL send `shutdown`, then `exit`, to every server, wait up to 3 s, then kill what is left. It SHALL be safe to call twice. After dispose, no server process and no child of one SHALL be left running, and new calls SHALL get an error.

#### Scenario: Clean exit
- **WHEN** dispose runs with a running `typescript-language-server`
- **THEN** the server and its `tsserver` children have exited within 4 s

#### Scenario: Hung server
- **WHEN** a server ignores `shutdown`
- **THEN** it is killed after 3 s and dispose still completes

### Requirement: Crash restart
When a server exits without being asked, it SHALL be restarted once, re-initialized, its tracked open documents re-opened, and readiness waited for again. Requests in flight at the crash SHALL fail with a short error that says the server restarted. On a second crash the key SHALL stay failed, and each call SHALL return an error with the last stderr lines (at most 10).

#### Scenario: First crash
- **WHEN** the server process is killed after it opened a document
- **THEN** a new server starts, the document is opened again, and the next call succeeds

#### Scenario: Second crash
- **WHEN** the restarted server also exits on its own
- **THEN** the next call returns an error with the server's last stderr lines and no new process starts

### Requirement: Server output hygiene
Server stderr SHALL always be read, logged to groot's stderr with an `[lsp:<id>]` prefix, and kept as the last 50 lines for crash errors. Nothing from a server SHALL reach groot's stdout.

#### Scenario: Chatty server
- **WHEN** a server writes megabytes to stderr
- **THEN** it does not block, the lines appear on groot's stderr with the prefix, and stdout stays pure

### Requirement: URI comparison
File URIs SHALL be compared by their decoded file path, never as strings, because runtimes and servers escape characters such as `@` differently.

#### Scenario: Path with @
- **WHEN** groot opens a file under a folder named `@scope` and the server answers with `%40scope` in the URI
- **THEN** the answer is matched to the opened document

### Requirement: Runtime parity
Lifecycle behaviour SHALL be the same under Bun and Node, through the runtime adapter.

#### Scenario: Both runtimes
- **WHEN** the integration harness runs the start, readiness, restart and exit cases under Bun and then under Node
- **THEN** both runs pass, against the fake server and against `typescript-language-server`
