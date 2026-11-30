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
Readiness SHALL follow the strategy of the engine that runs. The default strategy (A5) SHALL apply to every engine that asks for no other one: a server SHALL count as ready when at least one `$/progress` token began, every begun token has ended, and 500 ms passed with no progress message. A server that sends no progress SHALL count as ready 500 ms after its first `publishDiagnostics` for an opened document. A new progress begin after ready SHALL make the server not ready again until the rule holds again.

With the pull-diagnostics strategy, and when the server has the `diagnosticProvider` capability, groot SHALL send `textDocument/diagnostic` for each document it opens, and the server SHALL count as ready when every such request has an answer (a result or an error). A "busy, ask again" error (`ServerCancelled` or `ContentModified`) SHALL be asked again, up to 3 times, before it counts. A pull with no answer after the readiness cap SHALL count as answered, so it does not hold up later calls. Opening a document SHALL make it not ready until its answer arrives. Progress and pushed diagnostics SHALL NOT change this strategy. Without the capability, the default strategy SHALL apply.

For both strategies the wait SHALL be capped at 15 s; after the cap, the call goes on in a "warming" state with the elapsed time.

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

#### Scenario: Pull-diagnostics strategy
- **WHEN** an engine asks for the pull-diagnostics strategy, the server sends no progress and no push, and answers the pull for the opened file at 200 ms
- **THEN** readiness is reached at about 200 ms

#### Scenario: Dependents with the pull strategy
- **WHEN** three dependent files are opened and their pulls are answered at 100, 150 and 300 ms
- **THEN** the readiness wait after the opens ends at about 300 ms

#### Scenario: Busy pull answer
- **WHEN** the server answers the first two pulls for an opened file with `ServerCancelled`, then with a result
- **THEN** groot pulls three times and readiness is reached after the result

#### Scenario: Pull never answered
- **WHEN** the pull for an opened file gets no answer
- **THEN** the wait ends at the cap, and a later wait is not held up by that pull

#### Scenario: Real tsgo
- **WHEN** `tsgo` starts on the TS 7 single fixture and a file is opened
- **THEN** readiness is reached well before the cap (under 5 s) and a definition request returns the correct location

### Requirement: Open dependent projects
Before a cross-project query, the core SHALL offer one step that scans the server's root for a whole-word identifier in the provider's file types (skipping the provider's ignored directories), groups the matching files by the provider's project key, opens one file per group that has no open document yet (capped at 12), and then waits for readiness again. It SHALL report how many files it opened and whether the cap cut the list. A provider MAY mark files as isolated (a file the server sees only while it is open). Each isolated file SHALL be a group of its own, for any provider; the core SHALL NOT know why a file is isolated. The cap, the open-file limit and the `not searched` list SHALL treat isolated files the same way for every provider.

#### Scenario: Monorepo references
- **WHEN** a symbol in one package of the monorepo fixture is used in two other packages and the step runs before `references`
- **THEN** one file from each using package is opened and `references` returns the uses in all packages

#### Scenario: Already open
- **WHEN** every matching project already has an open document
- **THEN** no file is opened and no extra readiness wait happens

#### Scenario: Cap
- **WHEN** more than 12 projects match
- **THEN** 12 files are opened and the result says the list was capped

#### Scenario: Isolated files of a one-group provider
- **WHEN** a provider puts every file in one group and marks 3 files as isolated, and 2 of them use the name
- **THEN** those 2 files are opened, even though the group already has an open document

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
When a server exits without being asked, it SHALL be restarted once, re-initialized, its tracked open documents re-opened, and readiness waited for again. Requests in flight at the crash SHALL fail with a short error that says the server restarted. On a second crash close together (less than 5 minutes after the first) the server SHALL be failed, and each call on it SHALL return an error with the last stderr lines (at most 10). A crash after a healthy period of 5 minutes SHALL count as a first crash. Once a call got that error, the next call SHALL replace the failed server with a new start, unless its last process (the first start or the restart) was spawned less than 10 s before: then the call returns the error again, and says when a new start is tried. A failed start SHALL not be tried again for 10 s: a call in that time returns the start error and says when a new start is tried.

#### Scenario: First crash
- **WHEN** the server process is killed after it opened a document
- **THEN** a new server starts, the document is opened again, and the next call succeeds

#### Scenario: Second crash
- **WHEN** the restarted server also exits on its own
- **THEN** the next call returns an error with the server's last stderr lines and no new process starts

#### Scenario: Crash after a healthy period
- **WHEN** a restarted server ran for 5 minutes and then crashes
- **THEN** it is restarted again

#### Scenario: Call after a failure
- **WHEN** a call already got the failure error, the last process of the failed server was spawned more than 10 s before, and a call comes in
- **THEN** the failed server is shut down and a new one starts

#### Scenario: Failure between calls
- **WHEN** the second crash happens with no call in flight
- **THEN** the next call returns the error with the last stderr lines, and the call after it starts a new server

#### Scenario: Call soon after a failed start
- **WHEN** a start failed less than 10 s ago and a call comes in
- **THEN** the call returns the start error with no new start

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

### Requirement: Engine fallback
When the provider gives more than one engine for a root, a start that fails with one engine SHALL try the next one. A failed start is: the engine cannot find its binary or settings, the spawn fails, or the server exits or does not answer `initialize` in time. Before the next try, groot SHALL stop the failed process, drop the readiness and diagnostics state it left, and log exactly one warning line that names the failed engine, the reason (one line) and the next engine. A process exit during such a start SHALL NOT log its own error line. When the last engine fails, the start SHALL fail as before. A crash after a successful start SHALL restart the same engine, as before.

#### Scenario: Broken tsgo binary
- **WHEN** the tsgo binary exits at once with an error
- **THEN** ts-ls starts, the call succeeds, and the log has exactly one warning or error line, which names tsgo and ts-ls

#### Scenario: Progress of the failed server
- **WHEN** the first engine begins a progress token and exits before it answers `initialize`
- **THEN** the next engine becomes ready by its own signals, not at the cap

#### Scenario: No fallback left
- **WHEN** the only engine fails to start
- **THEN** the call returns the start error, as before

### Requirement: Shutdown message shape
`shutdown` SHALL be sent as a request with no `params` member, and `exit` as a notification with no `params` member (some servers reject `params: null`).

#### Scenario: Strict server
- **WHEN** groot shuts down a server
- **THEN** the `shutdown` and `exit` messages on the wire have no `params` key

### Requirement: Request progress is not loading
An engine MAY name the progress of a single request by its title (`EngineSetup.ignoreProgress`). Readiness SHALL ignore every message of such a progress token.

#### Scenario: Progress of a request
- **WHEN** a server begins an ignored progress after it was ready
- **THEN** it stays ready

#### Scenario: Other progress
- **WHEN** the engine names no progress
- **THEN** every progress counts, as before

### Requirement: Request timeout
Every LSP request sent through the handle SHALL have a timeout (`HandleTimeouts.requestMs`, default 40 s, so that with the 15 s readiness cap it ends before the 60 s tool-call limit of many MCP clients; an engine MAY set `EngineSetup.requestMs`). The timer SHALL start when the request is sent, so server start and readiness waits do not count. On timeout groot SHALL send `$/cancelRequest` and fail the request with a one-line error that names the method and the time, which the tool returns as its answer; a tool SHALL NOT swallow it into a fallback or a partial answer. `requestMs: 0` turns the timeout off. A caller's own abort SHALL stay a cancel, not a timeout. The timeout SHALL NOT apply to the disk write of a rename. A readiness pull that gets no answer SHALL be cancelled at the readiness cap.

#### Scenario: Hung method
- **WHEN** the server never answers one method
- **THEN** that request fails with "<method> timed out after <time>", the server gets `$/cancelRequest`, and later requests still work

#### Scenario: Unanswered readiness pull
- **WHEN** the server never answers the `textDocument/diagnostic` pull sent after an open
- **THEN** at the readiness cap the server is no longer busy and the pull gets `$/cancelRequest`
