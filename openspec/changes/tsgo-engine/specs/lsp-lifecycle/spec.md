## MODIFIED Requirements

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

## ADDED Requirements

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
