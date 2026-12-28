# Spec Delta

## MODIFIED Requirements

### Requirement: Readiness strategies
Readiness SHALL follow the strategy of the engine that runs. The default strategy (A5) SHALL apply to every engine that asks for no other one: a server SHALL count as ready when at least one `$/progress` token began, every begun token has ended, and 500 ms passed with no progress message. A server that sends no progress SHALL count as ready 500 ms after its first `publishDiagnostics` for an opened document. A new progress begin after ready SHALL make the server not ready again until the rule holds again.

With the pull-diagnostics strategy, and when the server has the `diagnosticProvider` capability, groot SHALL send `textDocument/diagnostic` for each document it opens, and the server SHALL count as ready when every such request has an answer (a result or an error). A "busy, ask again" error (`ServerCancelled` or `ContentModified`) SHALL be asked again, up to 3 times, before it counts. A pull with no answer after the readiness cap SHALL count as answered: a server with this strategy loads the project of a file before it answers any request about it, so the answer is complete without the wait, and the call SHALL go on with no "still loading" note. A server that never answers ends in the request timeout, an error. Opening a document SHALL make it not ready until its answer arrives. Progress and pushed diagnostics SHALL NOT change this strategy. Without the capability, the default strategy SHALL apply.

For every strategy the wait SHALL be capped at the provider's cap (15 s for TS); after the cap, the call goes on, with the default strategy in a "warming" state with the elapsed time.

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

#### Scenario: Slow pull, complete answer
- **WHEN** tsgo loads a project of 3,000 files and the readiness wait ends before the pull is answered
- **THEN** `groot refs` lists all uses, with no note, and `groot rename` is not refused

### Requirement: The tree scan skips what git ignores
The scan of the root that the warm-up, the dependents step and the text mentions of a rename or move use SHALL skip what git ignores when the root is in a git work tree, on top of the provider's ignored directories. It SHALL take the files from `git ls-files --cached --others --exclude-standard`, run through the runtime adapter (the core SHALL NOT use `node:` or `Bun.*` for it): a folder is walked only when a listed file is below it; a nested repository or a submodule is walked whole; a tracked file is kept. When the root is not in a git work tree, git is missing or fails, or the list is empty, the scan SHALL be as before. In a git work tree the scan SHALL also walk build folders (`dist`, `build` and `coverage` for TS) that hold a file git keeps, and SHALL keep the files that the provider calls source, those no server reads (`.vue`) too; without git it skips them by name.

#### Scenario: Ignored folder
- **WHEN** `.gitignore` lists `generated/`, `generated/x.ts` holds the name of a rename, and `scripts/note.ts` mentions it in a comment
- **THEN** the text mentions list `scripts/note.ts` and not `generated/x.ts`

#### Scenario: No git
- **WHEN** the root has no git work tree
- **THEN** the same files are scanned as before

#### Scenario: Nested repository
- **WHEN** an untracked folder is a git repository of its own
- **THEN** its files are scanned

#### Scenario: Package in a folder named build
- **WHEN** `packages/build` is tracked, has its own tsconfig, and uses a function of another package
- **THEN** `groot refs` of that function lists the uses in `packages/build`
