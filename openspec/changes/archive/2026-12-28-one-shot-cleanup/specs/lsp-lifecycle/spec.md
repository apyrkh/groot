# Spec Delta

## ADDED Requirements

### Requirement: A failed server stays failed
On a second crash the server SHALL stay failed until the command ends: every use of it SHALL return an error with the last stderr lines (at most 10), and no new process SHALL start. The same holds for a start that failed on every engine: a later name of the same command gets the same error. No text SHALL promise a new start.

#### Scenario: Second crash
- **WHEN** the restarted server also exits on its own
- **THEN** the next use returns an error with the server's last stderr lines and no new process starts

#### Scenario: Several names with a broken server
- **WHEN** no engine can start and `groot def A B` runs
- **THEN** stderr has the start error for `A` and for `B`, the server was started once per engine, and no line says that groot tries again

### Requirement: One restart after a crash
When a server exits without being asked, it SHALL be restarted once, re-initialized, its tracked open documents re-opened, and readiness waited for again. Requests in flight at the crash SHALL fail with a short error that says the server restarted.

#### Scenario: First crash
- **WHEN** the server process is killed after it opened a document
- **THEN** a new server starts, the document is opened again, and the next request succeeds

## MODIFIED Requirements

### Requirement: Registry key
Servers SHALL be keyed by the real path of the workspace root and the provider. A file outside the given root SHALL get its own key: its git top-level directory, or else the nearest directory with one of the provider's root markers. A file whose extension no provider claims SHALL give `no provider for .<ext> (supported: <list>)`.

#### Scenario: Symlinked root
- **WHEN** two calls use a root and a symlink to the same root
- **THEN** both use one server

#### Scenario: File outside the root
- **WHEN** a call names a file in another git repo
- **THEN** a separate server is started with that repo's top-level directory as its root

#### Scenario: Unsupported extension
- **WHEN** a call names `main.py`
- **THEN** the result is an error `no provider for .py (supported: ...)` and no server starts

### Requirement: Open dependent projects
Before a cross-project query, the core SHALL offer one step that scans the server's root for a whole-word identifier in the provider's file types (skipping the provider's ignored directories), groups the matching files by the provider's project key, opens one file per group that has no open document yet (capped at 100), and then waits for readiness again. It SHALL report how many files it opened and whether the cap cut the list. A provider MAY mark files as isolated (a file the server sees only while it is open). Each isolated file SHALL be a group of its own, for any provider; the core SHALL NOT know why a file is isolated. The cap, the open-file limit and the `not searched` list SHALL treat isolated files the same way for every provider. When the provider marks every source file of the root as isolated (for TS: no project config at all), there is no project to load, so that cap SHALL NOT apply: the step SHALL open every file that uses the name, bounded only by the open-file limit; the rest SHALL be named as not searched, with the "too many" way on.

#### Scenario: Monorepo references
- **WHEN** a symbol in one package of the monorepo fixture is used in two other packages and the step runs before `references`
- **THEN** one file from each using package is opened and `references` returns the uses in all packages

#### Scenario: Already open
- **WHEN** every matching project already has an open document
- **THEN** no file is opened and no extra readiness wait happens

#### Scenario: Cap
- **WHEN** more than 100 projects match
- **THEN** 100 files are opened and the result says the list was capped

#### Scenario: Isolated files of a one-group provider
- **WHEN** a provider puts every file in one group and marks 3 files as isolated, and 2 of them use the name
- **THEN** those 2 files are opened, even though the group already has an open document

#### Scenario: Every file isolated
- **WHEN** the provider isolates every file and 30 files use the name
- **THEN** all 30 files are opened and none is named as not searched

#### Scenario: Every file isolated, past the open-file limit
- **WHEN** the provider isolates every file and 205 files use the name, with none open
- **THEN** 198 files are opened, the other 7 are named as not searched, and the result says they cannot all stay loaded at once

### Requirement: Shutdown and dispose
`dispose()` SHALL send `shutdown`, then `exit`, to every server and kill a server that did not answer `shutdown` in 250 ms or did not exit in 350 ms in total. The answer is printed and the files are written by then, so a longer wait only costs time. It SHALL be safe to call twice. After dispose, no server process and no child of one SHALL be left running, and new calls SHALL get an error.

#### Scenario: Clean exit
- **WHEN** dispose runs with a running `typescript-language-server`
- **THEN** the server and its `tsserver` children have exited within 4 s

#### Scenario: Hung server
- **WHEN** a server ignores `shutdown`
- **THEN** it is killed after the 350 ms and dispose completes

### Requirement: Server output hygiene
Server stderr SHALL always be read, given to the logger with an `[lsp:<id>]` prefix (printed only with `GROOT_LOG`, see shell-command "Logs"), and kept as the last 50 lines for crash errors. Nothing from a server SHALL reach groot's stdout.

#### Scenario: Chatty server
- **WHEN** a server writes megabytes to stderr and `GROOT_LOG` is set
- **THEN** it does not block, the lines appear on groot's stderr with the prefix, and stdout stays pure

### Requirement: Initialize handshake and capabilities
Start SHALL send `initialize` with the root as `rootUri` and the only workspace folder, the provider's `initializationOptions`, and client capabilities that include `window.workDoneProgress`, UTF-16 positions, `workspace.fileOperations` with `willRename` (no dynamic registration). Then it SHALL send `initialized`. Server capabilities SHALL be parsed into plain values, accepting both number and object forms where LSP allows both; this includes whether the server declared `workspace.fileOperations.willRename`. Server-to-client requests (`window/workDoneProgress/create`, `workspace/configuration`, `client/registerCapability`, `workspace/workspaceFolders`) SHALL get valid answers; unknown ones SHALL get a "method not found" error.

#### Scenario: Object-form sync capability
- **WHEN** the server returns `textDocumentSync` as an object
- **THEN** the parsed sync kind is read from its `change` field and start succeeds

#### Scenario: Configuration request
- **WHEN** the server sends `workspace/configuration`
- **THEN** groot answers with the engine's settings for each requested section, in order

#### Scenario: File operations
- **WHEN** the server declares `workspace.fileOperations.willRename` with filters
- **THEN** the parsed capabilities say `willRename` is supported

### Requirement: Request timeout
Every LSP request sent through the handle SHALL have a timeout (`HandleTimeouts.requestMs`, default 40 s, so that with the 15 s readiness cap it ends within a minute). The timer SHALL start when the request is sent, so server start and readiness waits do not count. On timeout groot SHALL send `$/cancelRequest` and fail the request with a one-line error that names the method and the time, which the tool returns as its answer; a tool SHALL NOT swallow it into a fallback or a partial answer. `requestMs: 0` turns the timeout off. A caller's own abort SHALL stay a cancel, not a timeout. The timeout SHALL NOT apply to the disk write of a rename. A readiness pull that gets no answer SHALL be cancelled at the readiness cap.

#### Scenario: Hung method
- **WHEN** the server never answers one method
- **THEN** that request fails with "<method> timed out after <time>", the error says that a new command starts from nothing, the server gets `$/cancelRequest`, and later requests still work

#### Scenario: Unanswered readiness pull
- **WHEN** the server never answers the `textDocument/diagnostic` pull sent after an open
- **THEN** at the readiness cap the server is no longer busy and the pull gets `$/cancelRequest`

## REMOVED Requirements

### Requirement: Idle shutdown
**Reason**: Only a process that lives for hours needs it. groot ends after one command.
**Migration**: None. Every server stops when the command ends ("Shutdown and dispose").

### Requirement: Server limits
**Reason**: Only a process that lives for hours needs it. groot ends after one command. A server was stopped only after two idle minutes, so the limits never had an effect on a command.
**Migration**: None. `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` are no longer read; the README has not named them since the MCP server was removed.

### Requirement: Crash restart
**Reason**: The five minutes, the ten seconds and the promise of a new start held only for a long-lived process.
**Migration**: See "One restart after a crash" and "A failed server stays failed".
