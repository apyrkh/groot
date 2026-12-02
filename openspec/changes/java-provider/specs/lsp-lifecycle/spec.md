## MODIFIED Requirements

### Requirement: Readiness
Readiness SHALL follow the strategy of the engine that runs. The default strategy (A5) SHALL apply to every engine that asks for no other one: a server SHALL count as ready when at least one `$/progress` token began, every begun token has ended, and 500 ms passed with no progress message. A server that sends no progress SHALL count as ready 500 ms after its first `publishDiagnostics` for an opened document. A new progress begin after ready SHALL make the server not ready again until the rule holds again.

With the pull-diagnostics strategy, and when the server has the `diagnosticProvider` capability, groot SHALL send `textDocument/diagnostic` for each document it opens, and the server SHALL count as ready when every such request has an answer (a result or an error). A "busy, ask again" error (`ServerCancelled` or `ContentModified`) SHALL be asked again, up to 3 times, before it counts. A pull with no answer after the readiness cap SHALL count as answered, so it does not hold up later calls. Opening a document SHALL make it not ready until its answer arrives. Progress and pushed diagnostics SHALL NOT change this strategy. Without the capability, the default strategy SHALL apply.

With the ready-signal strategy, the engine names a server notification and a test of its params. The server SHALL count as ready once a notification passes the test, and SHALL stay ready until the server restarts. Progress, diagnostics and document opens SHALL NOT change this strategy. A signal that arrives before the strategy is set up SHALL still count.

For every strategy the wait SHALL be capped at the provider's cap (15 s for TS and Python, 30 s for Java); after the cap, the call goes on in a "warming" state with the elapsed time, except for the ready-signal strategy (see "Importing answer").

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

#### Scenario: Ready signal
- **WHEN** an engine asks for the ready-signal strategy, the server sends progress that ends at 1 s and the signal at 4 s
- **THEN** readiness is reached at about 4 s, and a later progress begin does not make it not ready

#### Scenario: Ready signal after a restart
- **WHEN** a server that had sent its signal crashes and restarts
- **THEN** it is not ready until the new process sends the signal

## ADDED Requirements

### Requirement: Importing answer
When a call waits for a server with the ready-signal strategy and the cap passes without the signal, groot SHALL send no request for the call to that server and SHALL return a normal answer (not an error) instead of the tool's output:

`<engine> is importing the project: <N> s so far. A first import downloads dependencies and can take minutes. Nothing was searched yet; repeat this call in <cap> s.`

`<N>` is the time since the server started (or restarted); `<cap>` is the provider's cap in seconds. The server SHALL keep importing in the background, and a repeated call SHALL wait up to the cap again.

A provider MAY set an import ceiling (5 minutes for Java). When the signal has not come by the ceiling, measured from the server's start (or restart), groot SHALL stop giving the importing answer: a call SHALL NOT wait past the ceiling, SHALL send its requests, and SHALL add one note line to its answer: `(<engine> has not finished importing after <M> min; results may be incomplete)`, with `<M>` in whole minutes. `lsp_rename` SHALL still write nothing in that state and SHALL say why with the note; with `dryRun=true` it SHALL show the edit. `lsp_rename` SHALL write nothing. In `lsp_diagnostics` with several files, a file of an importing server SHALL show this text in its section, and the call SHALL be an error only when every file failed for another reason. In `lsp_workspace_symbol`, an importing server SHALL be left out and the text added as a note; when every server is importing, the text SHALL be the whole answer. Tool and core code SHALL NOT name a language in this text.

#### Scenario: First call during import
- **WHEN** `lsp_references` is called on a server whose signal comes 50 s after start, with a 30 s cap
- **THEN** after 30 s the answer is the importing text with `30 s so far`, it is not an error, and the server got no references request

#### Scenario: Repeat call
- **WHEN** the same call is repeated 30 s later and the signal comes 20 s into the wait
- **THEN** the call returns the normal references answer

#### Scenario: Call near the ceiling
- **WHEN** a call starts 4 min 50 s after start, with a 30 s cap and a 5 min ceiling, and the signal never comes
- **THEN** the call waits about 10 s, sends its request, and the answer ends with `(<engine> has not finished importing after 5 min; results may be incomplete)`

#### Scenario: Stuck import
- **WHEN** `lsp_references` is called 6 minutes after start and the signal never came
- **THEN** the call does not wait, the server gets the references request, and the answer has the normal references output and the note with `after 6 min`

#### Scenario: Workspace search with one importing server
- **WHEN** `lsp_workspace_symbol` runs in a repo where the TS server is ready and the Java server is importing
- **THEN** the TS symbols are listed, followed by the importing text as a note

### Requirement: Disk changes before a call
An engine MAY ask to tell its server about disk changes before each call. groot SHALL then run the engine's step once per tool call and server, before it opens the call's file and waits for readiness, with a way to send notifications and to tell whether a path is open. Calls that overlap SHALL share one run of the step.

#### Scenario: Step runs before the open
- **WHEN** an engine has the step and a tool call starts
- **THEN** the step's notifications reach the server before the `didOpen` of the call's file

### Requirement: Start cleanup when readiness setup fails
If the readiness setup after the handshake throws, the start SHALL fail with that error and the server SHALL be shut down, so no process is left.

#### Scenario: Throwing setup
- **WHEN** the engine setup makes the readiness setup throw after `initialize`
- **THEN** the start rejects with the error and the server process has exited
