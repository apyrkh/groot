# server-status Specification

## Purpose
The `groot status` command shows what this groot process runs: its version and runtime, and for each language server its root, engine, readiness, memory, open documents and idle time.

## Requirements

### Requirement: Tool and input
groot SHALL have a status operation in its core (named `groot_status` inside the code), reached by the `groot status` command, with no arguments. A call SHALL NOT start a language server, SHALL NOT open or sync a document, and SHALL NOT reset any server's idle timer.

#### Scenario: No arguments
- **WHEN** `groot status` runs with an argument
- **THEN** the result is a usage error, and no server process is started

#### Scenario: Status does not count as use
- **WHEN** in a long-lived core a server has been idle for 9 minutes and the status operation runs
- **THEN** the server still shuts down at the 10-minute idle mark

### Requirement: Header line
In a long-lived core (not one-shot), the first line SHALL be `groot <version> · pid <pid> · <runtime> <runtime version>`, where the version is the package version, the pid is the groot process id, and the runtime is `bun` or `node`. No front end runs a long-lived core; the shell command uses the one-shot header ("One-shot header").

#### Scenario: Header on Node
- **WHEN** a long-lived core of groot 0.2.0 runs on Node 24.11.0 with pid 4121
- **THEN** the first line is `groot 0.2.0 · pid 4121 · node 24.11.0`

### Requirement: No server line
When no server is known to the registry in a process that stays alive, the first line after the header SHALL be `no language servers running (one starts on the first call for a file)`. Stopped-server lines, if any, SHALL follow it.

#### Scenario: Fresh process
- **WHEN** `groot_status` is the first call of a session
- **THEN** the output is the header, the no-server line and the found block, and no server process is started

#### Scenario: All servers stopped
- **WHEN** the only server was stopped for idle time 12 minutes ago
- **THEN** the output is the header, the no-server line, one stopped line ending with `stopped 12m ago (idle)`, and the found block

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

### Requirement: Found language servers
The output of `groot_status` SHALL end with the language servers groot finds for the workspace root of the call, without starting any: the line `language servers for <root> (found, not started):` (the root with the home directory as `~`), then for each language that has engines which can say where they are (the TypeScript provider; not the frozen Python and Java providers) one line with its name, followed by one line per engine in the order groot tries them. After them, the structure-only languages SHALL follow (file-structure "Status of structure-only languages"), then the extra servers (extra-servers "Status of extra servers"). When no provider can say and no structure-only language or extra server is known, the line SHALL be `no language server is known for this project`. A call SHALL NOT start a server, open a document or reset an idle timer.

- Language line: `<Language>`, with ` (set: <NAME=value> …)` when `GROOT_TS_ENGINE` or `GROOT_TS_SERVER_PATH` is set (the environment settings of that provider).
- Found engine: `  <engine>  <role> · [<detail> · ]<source> · <path>`. `role` is `first` for the first found engine of the language and `fallback` for the others. `detail` is the TypeScript version where known (`TS 7.0.2`, or `TS 6.0.3 (bundled)` for the TypeScript an engine would use). `source` is `project`, `project <folder>`, `PATH`, `bundled` or `env`. `path` is the file that starts, relative to the root when it lies below it, else absolute with the home directory as `~`.
- Missing engine: `  <engine>  not found · checked <place>, <place> … · get it: <command>`. The `get it` part is left out when an override variable caused the miss.
- Search that threw: `  <engine>  not found · <reason>` (the first line of the error). When the list of a language's engines cannot be built, the language is still listed, with one line `  engines  not found · <reason>`; a structure-only language whose grammar search throws gets the same line under its id. A thrown error SHALL NOT drop a language or fail the status.
- The engine names, the places and the commands SHALL come from the engine, not from tool or core code.

#### Scenario: TypeScript 7 in the project
- **WHEN** the root has `typescript` 7.0.2 and `typescript-language-server` is only bundled
- **THEN** the block has the line `TypeScript`, then `  tsgo  first · TS 7.0.2 · project · <path>` and `  typescript-language-server  fallback · TS 6.0.3 (bundled) · bundled · <path>`

#### Scenario: Engine not found
- **WHEN** `GROOT_TS_ENGINE=vtsls` is set and `vtsls` is in no place
- **THEN** the language line is `TypeScript (set: GROOT_TS_ENGINE=vtsls)` and the engine line is `  vtsls  not found · checked <places> · get it: npm i -D @vtsls/language-server`

#### Scenario: Wrong override
- **WHEN** `GROOT_TS_SERVER_PATH` names a file that does not exist
- **THEN** the engine line says `not found · checked GROOT_TS_SERVER_PATH=<path> (does not exist)` and has no `get it` part

#### Scenario: Extra server installed
- **WHEN** the project has `node_modules/.bin/cssmodules-language-server`
- **THEN** the block ends with `CSS Modules (extra server: def and hover at a place)` and `  cssmodules-language-server  found · project · node_modules/.bin/cssmodules-language-server`

### Requirement: One-shot header
In a process that serves one call (the shell), the header SHALL be `groot <version> · <runtime> <runtime version>` with no pid, and the output SHALL have no running-server line, no `no language servers running` line and no stopped line: there is no session to show. The found block SHALL follow the header.

#### Scenario: Shell call
- **WHEN** `groot status` runs in a shell
- **THEN** the first line is `groot 0.7.0 · node 24.11.0` and the second is the `language servers for …` line

### Requirement: One line per running server
After the header, there SHALL be one line per server known to the registry, sorted by root, then by language:

`<language>  <root>  <engine>[ · <detail>] · <state>[ · <rss>] · <n> open · <idle>`

- `language`: the provider id (`ts`).
- `root`: the server's root as an absolute path, with the home directory shown as `~`.
- `engine`: the engine's display name; `detail`: the engine's status detail, when it gives one.
- `state`: `ready`, `warming <N>s` (seconds since the server last became busy), `starting`, `restarting`, or `failed`.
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

#### Scenario: RSS not available
- **WHEN** the process-tree RSS cannot be measured
- **THEN** the line shows `RSS ?` and the call still succeeds

#### Scenario: Two roots
- **WHEN** servers run for `/a` and `/b`
- **THEN** there are two server lines, `/a` first
