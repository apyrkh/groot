# server-status Specification

## Purpose
The `groot_status` tool shows what this groot process runs: its version and runtime, and for each language server its root, engine, readiness, memory, open documents and idle time.

## Requirements

### Requirement: Tool and input
groot SHALL offer a tool named `groot_status` with no arguments. A call SHALL NOT start a language server, SHALL NOT open or sync a document, and SHALL NOT reset any server's idle timer.

#### Scenario: No arguments
- **WHEN** a client lists tools
- **THEN** `groot_status` is listed with an input schema that has no properties

#### Scenario: Status does not count as use
- **WHEN** a server has been idle for 9 minutes and `groot_status` is called
- **THEN** the server still shuts down at the 10-minute idle mark

### Requirement: Header line
The first line SHALL be `groot-mcp <version> · pid <pid> · <runtime> <runtime version>`, where the version is the package version, the pid is the groot process id, and the runtime is `bun` or `node`.

#### Scenario: Header on Node
- **WHEN** groot 0.2.0 runs on Node 24.11.0 with pid 4121
- **THEN** the first line is `groot-mcp 0.2.0 · pid 4121 · node 24.11.0`

### Requirement: One line per server
After the header, there SHALL be one line per server known to the registry, sorted by root, then by language:

`<language>  <root>  <engine>[ · <detail>] · <state>[ · <rss>] · <n> open · <idle>`

- `language`: the provider id (`ts`).
- `root`: the server's root as an absolute path, with the home directory shown as `~`.
- `engine`: the engine's display name; `detail`: the engine's status detail, when it gives one.
- `state`: `ready`, `warming <N>s` (seconds since the server last became busy), `importing <N>s` (a server with the ready-signal strategy whose signal has not come; seconds since it started or restarted), `importing <M>m (stuck?)` (the same, at or past the provider's import ceiling; whole minutes), `starting`, `restarting`, or `failed`.
- `rss`: the RSS of the server's process tree (the server and all its children), as `<N> MB` below 1 GB and `<N.N> GB` from 1 GB; `RSS ?` when it cannot be measured.
- `n open`: the number of documents groot has open in that server.
- `idle`: `idle <N>s` below one minute, `idle <N>m` from one minute, or `busy` while a call uses the server.

A server that is still starting SHALL show only language, root, engine and `starting`. Tool and core code SHALL NOT contain language names; the engine name and detail come from the engine.

#### Scenario: Ready TS server
- **WHEN** one TS server runs on `/Users/me/repo` with workspace TypeScript 6.0.3, is ready, uses 1.2 GB, has 14 open documents and was last used 2 minutes ago
- **THEN** its line is `ts  ~/repo  typescript-language-server · TS 6.0.3 (workspace) · ready · 1.2 GB · 14 open · idle 2m`

#### Scenario: Warming server
- **WHEN** a server became busy 3 seconds ago and has not finished loading
- **THEN** its state is `warming 3s`

#### Scenario: Importing server
- **WHEN** a jdtls server started 45 seconds ago and has not sent its ready signal
- **THEN** its line is `java  ~/repo  jdtls · PATH · importing 45s · <rss> · 1 open · idle <N>s`, also when no document is open

#### Scenario: Stuck import
- **WHEN** a jdtls server started 6 minutes ago, has not sent its ready signal, and the provider's import ceiling is 5 minutes
- **THEN** its state is `importing 6m (stuck?)`

#### Scenario: RSS not available
- **WHEN** the process-tree RSS cannot be measured
- **THEN** the line shows `RSS ?` and the call still succeeds

#### Scenario: Two roots
- **WHEN** servers run for `/a` and `/b`
- **THEN** there are two server lines, `/a` first

### Requirement: No server line
When no server is known to the registry, the first line after the header SHALL be `no language servers running (one starts on the first call for a file)`. Stopped-server lines, if any, SHALL follow it.

#### Scenario: Fresh process
- **WHEN** `groot_status` is the first call of a session
- **THEN** the output is the header and the no-server line, and no server process is started

#### Scenario: All servers stopped
- **WHEN** the only server was stopped for idle time 12 minutes ago
- **THEN** the output is the header, the no-server line, and one stopped line ending with `stopped 12m ago (idle)`

### Requirement: Plain text locked by golden tests
The output SHALL come from a pure formatter and SHALL be plain text, never raw LSP JSON. Golden tests SHALL lock the shapes: no server, one ready server, a warming server, a starting server, a busy server, an unknown RSS, two roots, a stopped server for each reason, and a stopped server with no running server.

#### Scenario: Golden test
- **WHEN** the formatter gets a fixed status snapshot
- **THEN** its output matches the stored golden file byte for byte

### Requirement: Real engine
A test with the real TS engine SHALL call a tool on the single fixture, then `groot_status`, and check the server line: root, engine name, a TS version with source `workspace` or `bundled`, `ready`, an RSS in MB or GB, `1 open`, and an idle time.

#### Scenario: After a definition call
- **WHEN** `lsp_definition` ran once on the single fixture and then `groot_status` is called
- **THEN** the output has exactly one `ts` line, and it matches the shape above with `ready` and `1 open`

### Requirement: Engine that runs
The `engine` and `detail` in a server line SHALL be those of the engine that runs for that root, so after a fallback they name the fallback engine. While a server is still starting, the line SHALL name the engine groot is trying.

#### Scenario: tsgo on a TS 7 workspace
- **WHEN** tsgo serves `/Users/me/repo` with workspace TypeScript 7.0.2 and `lsp_definition` ran once
- **THEN** the line starts with `ts  ~/repo  tsgo · TS 7.0.2 (workspace) · ready`

#### Scenario: After a fallback
- **WHEN** tsgo failed to start and ts-ls serves the root
- **THEN** the line names `typescript-language-server`

### Requirement: Stopped servers
groot SHALL remember the last 5 servers it stopped because of the idle time or the server budget, with the time and the reason. A server stopped by dispose, or a failed server that was replaced, SHALL NOT be remembered. When a server for the same root and language starts again, its record SHALL be removed.

`groot_status` SHALL list them after the running servers, newest first, one line each:

`<language>  <root>  <engine> · stopped <age> ago (<reason>)`

- `age`: `<N>s` below one minute, `<N>m` below one hour, else `<N>h`.
- `reason`: `idle`, `memory budget <size>, GROOT_MEMORY_MB` (size as in the RSS column), or `server cap <N>, GROOT_MAX_SERVERS`.

#### Scenario: Evicted for memory
- **WHEN** the `ts` server of `/Users/me/wt-a` (engine `typescript-language-server`) was stopped 3 minutes ago by a 4.5 GB budget
- **THEN** the status has the line `ts  ~/wt-a  typescript-language-server · stopped 3m ago (memory budget 4.5 GB, GROOT_MEMORY_MB)`

#### Scenario: Idle stop
- **WHEN** a server was stopped for idle time 40 seconds ago
- **THEN** its line ends with `stopped 40s ago (idle)`

#### Scenario: Started again
- **WHEN** a stopped root gets a call and its server starts again
- **THEN** its stopped line is gone and its running line is shown

#### Scenario: Only the last five
- **WHEN** 7 servers were stopped
- **THEN** only the 5 most recent stops are listed

### Requirement: Diagnostics server line
A server that a provider starts only for diagnostics of a root SHALL have its own line in `groot_status`, with the word `diagnostics` right after the engine name, and the same fields as any server line. The line of the server that serves the root SHALL not change.

#### Scenario: Two servers for one root
- **WHEN** tsgo serves `/Users/me/repo` (workspace TypeScript 6.0.3) and `lsp_diagnostics` ran once
- **THEN** one line starts with `ts  ~/repo  tsgo · TS 7.0.2 (bundled)` and another with `ts  ~/repo  typescript-language-server · diagnostics · TS 6.0.3 (workspace)`
