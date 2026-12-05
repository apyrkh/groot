## ADDED Requirements

### Requirement: Readiness strategies
Readiness SHALL follow the strategy of the engine that runs. The default strategy (A5) SHALL apply to every engine that asks for no other one: a server SHALL count as ready when at least one `$/progress` token began, every begun token has ended, and 500 ms passed with no progress message. A server that sends no progress SHALL count as ready 500 ms after its first `publishDiagnostics` for an opened document. A new progress begin after ready SHALL make the server not ready again until the rule holds again.

With the pull-diagnostics strategy, and when the server has the `diagnosticProvider` capability, groot SHALL send `textDocument/diagnostic` for each document it opens, and the server SHALL count as ready when every such request has an answer (a result or an error). A "busy, ask again" error (`ServerCancelled` or `ContentModified`) SHALL be asked again, up to 3 times, before it counts. A pull with no answer after the readiness cap SHALL count as answered, so it does not hold up later calls. Opening a document SHALL make it not ready until its answer arrives. Progress and pushed diagnostics SHALL NOT change this strategy. Without the capability, the default strategy SHALL apply.

For every strategy the wait SHALL be capped at the provider's cap (15 s for TS); after the cap, the call goes on in a "warming" state with the elapsed time.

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

### Requirement: Server limits
groot SHALL have two limits per process: a server cap (`GROOT_MAX_SERVERS`, default 8) and a memory budget (`GROOT_MEMORY_MB`, default a quarter of the machine's physical memory). `0` SHALL turn a limit off. A value that is not a whole number of 0 or more SHALL log a warning and use the default.

Each time a new server has started (its start succeeded), groot SHALL stop other servers, least recently used first, while the number of servers (the new one counted, a crashed server not counted) is above the cap, or while the process-tree RSS of the other running servers, summed, is above the budget. The check SHALL NOT delay or refuse the call that starts the new server.

A server SHALL NOT be stopped by this check when it is the new server, when it is still starting, when a call is using it, or when its last use was less than 2 minutes ago. When no server can be stopped, the new server SHALL still start, and the limit is exceeded until a later check.

When the RSS cannot be measured (Windows, or `ps` fails), the memory budget SHALL be skipped for that check; the server cap SHALL still apply.

A server stopped by this check SHALL be shut down like an idle server. The next call that needs it SHALL start it again and answer as on a first start (readiness wait or warming note).

#### Scenario: Server cap
- **WHEN** the cap is 2, servers for roots `/a` (last used 5 minutes ago) and `/b` (3 minutes ago) run with no call, and a call starts a server for `/c`
- **THEN** the `/a` server gets `shutdown` and `exit`, `/b` and `/c` keep running, and the `/c` call answers normally

#### Scenario: Memory budget
- **WHEN** the budget is 2 GB, servers for `/a` (1.5 GB, last used 6 minutes ago) and `/b` (1.0 GB, 3 minutes ago) run with no call, and a call starts a server for `/c`
- **THEN** only the `/a` server is stopped, because the remaining 1.0 GB is within the budget

#### Scenario: Recently used server is kept
- **WHEN** the cap is 1, the `/a` server was last used 30 seconds ago, and a call starts a server for `/b`
- **THEN** the `/a` server keeps running, both servers run, and the `/b` call answers normally

#### Scenario: Busy server is kept
- **WHEN** the cap is 1 and the only other server has a call in flight
- **THEN** it keeps running and the new server starts

#### Scenario: Limits off
- **WHEN** `GROOT_MAX_SERVERS=0` and `GROOT_MEMORY_MB=0`
- **THEN** no server is stopped by the check, as before this change

#### Scenario: Invalid value
- **WHEN** `GROOT_MEMORY_MB=lots`
- **THEN** a warning is logged and the default budget is used

#### Scenario: RSS not available
- **WHEN** the RSS cannot be measured and the cap is not reached
- **THEN** no server is stopped

#### Scenario: Failed start
- **WHEN** the cap is 1, the `/a` server is idle for 5 minutes, and the start of a server for `/b` fails
- **THEN** the `/a` server keeps running and nothing is recorded as stopped

#### Scenario: Call to a stopped root
- **WHEN** the `/a` server was stopped by the check and a call for a file in `/a` comes later
- **THEN** a new server process starts for `/a`, the call waits for readiness as on a first start, and its answer has the normal shape

## REMOVED Requirements

### Requirement: Readiness
**Reason**: Python and Java are removed by the owner's decision on 2026-12-05. The ready-signal strategy and the importing state served only Java; a MODIFIED block cannot drop scenarios, so the requirement is removed and added again as "Readiness strategies".
**Migration**: See "Readiness strategies": the same rules without the ready-signal strategy.

### Requirement: Server budget
**Reason**: Python and Java are removed by the owner's decision on 2026-12-05. The ready-signal strategy and the importing state served only Java; a MODIFIED block cannot drop scenarios, so the requirement is removed and added again as "Server limits".
**Migration**: See "Server limits": the same limits; no server is kept for being in an import.

### Requirement: Request progress is not loading
**Reason**: Python support is removed by the owner's decision on 2026-12-05; only its engine used this.
**Migration**: None. Every progress counts for readiness.

### Requirement: Importing answer
**Reason**: Java support is removed by the owner's decision on 2026-12-05; only its engine used this. Its ready signal and import ceiling are removed with it.
**Migration**: None. A server that is not ready at the cap gives the warming note.

### Requirement: Disk changes before a call
**Reason**: Java support is removed by the owner's decision on 2026-12-05; only its engine used this.
**Migration**: None.

### Requirement: Supported list without frozen languages
**Reason**: Python and Java are removed by the owner's decision on 2026-12-05, so no provider is frozen. The `supported:` list names every provider's extensions (see "Registry key").
**Migration**: None.

## MODIFIED Requirements

### Requirement: Request timeout
Every LSP request sent through the handle SHALL have a timeout (`HandleTimeouts.requestMs`, default 40 s, so that with the 15 s readiness cap it ends before the 60 s tool-call limit of many MCP clients). The timer SHALL start when the request is sent, so server start and readiness waits do not count. On timeout groot SHALL send `$/cancelRequest` and fail the request with a one-line error that names the method and the time, which the tool returns as its answer; a tool SHALL NOT swallow it into a fallback or a partial answer. `requestMs: 0` turns the timeout off. A caller's own abort SHALL stay a cancel, not a timeout. The timeout SHALL NOT apply to the disk write of a rename. A readiness pull that gets no answer SHALL be cancelled at the readiness cap.

#### Scenario: Hung method
- **WHEN** the server never answers one method
- **THEN** that request fails with "<method> timed out after <time>", the server gets `$/cancelRequest`, and later requests still work

#### Scenario: Unanswered readiness pull
- **WHEN** the server never answers the `textDocument/diagnostic` pull sent after an open
- **THEN** at the readiness cap the server is no longer busy and the pull gets `$/cancelRequest`
