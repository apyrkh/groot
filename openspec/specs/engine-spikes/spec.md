# engine-spikes Specification

## Purpose
Spike scripts answer open engine questions before `lsp-core` is built. They must not change what ships, and their results must be written down.

## Requirements

### Requirement: Spikes are isolated from the shipped package
Spike scripts and their dependencies SHALL live under `spikes/` with their own `package.json`. They SHALL NOT be added to `src/` or to the root dependencies, and the published file list of `npm pack` SHALL be the same as before this change.

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run` runs before and after this change
- **THEN** both runs list the same files

#### Scenario: Repo check
- **WHEN** `bun run verify` runs after this change
- **THEN** it passes and does not run or lint the spikes

### Requirement: Spikes are reproducible
Each spike SHALL be runnable with one documented command. Real repos SHALL be pinned by commit SHA and tool versions SHALL be pinned in the spike lockfile. Raw results SHALL be written as JSON to `spikes/results/`.

#### Scenario: Rerun
- **WHEN** a spike is run again from a clean cache using the documented command
- **THEN** it uses the same repo commits and tool versions and writes a new result file

### Requirement: Results are recorded in the project context
The outcome of S1, S2 and S3 SHALL be written into `docs/project-context.md` A4 (engine) and A7 (all spikes), and the outcome of S4 SHALL be written into C3, each with its measured numbers, its decision or proposed rule, and the date. A spike SHALL NOT change a locked decision, the default engine or the current version's scope; it only records a recommendation.

#### Scenario: Engine confirmed
- **WHEN** S1 meets the criteria for `typescript-language-server`
- **THEN** A4 and A7 record the numbers and say the default is confirmed

#### Scenario: Different default suggested
- **WHEN** S1 suggests a different default engine
- **THEN** work stops and the user is asked, and A4 and §1 are not changed without their answer

#### Scenario: S4 recorded
- **WHEN** S4 finishes
- **THEN** C3 has a "Spike S4 result" block with the numbers, a proposed rule for the v0.3 `tsgo` engine, and a note on whether the TS 7 engine halves RSS against ts-ls (the C2 daemon reopen trigger)

#### Scenario: Engine move into the current version suggested
- **WHEN** S4 suggests moving the `tsgo` engine into v0.2
- **THEN** C3 records it as a recommendation for the user, and no engine work is planned in `src/` and no build order is changed

### Requirement: New engines are compared with the default in the same run
A spike that measures a new engine SHALL run the default engine (`typescript-language-server`) as a baseline in the same session, on the same machine, repos and ground truth, with the same number of cold runs.

#### Scenario: S4 baseline
- **WHEN** S4 measures `tsgo` on a repo
- **THEN** the same result file has ts-ls numbers for that repo from the same session

### Requirement: Committed results hold no private data
Result files in `spikes/results/` and spike text in `docs/` SHALL NOT contain local absolute paths, user names, email addresses or names of other local projects. Paths inside the repo checkout SHALL be written as `<repo>/...`.

#### Scenario: Path in a server message
- **WHEN** a server log or error that is saved to a result file holds the absolute path of the checkout
- **THEN** the saved file shows `<repo>/` instead of that path

#### Scenario: Diff scan before push
- **WHEN** the change is pushed for the first time
- **THEN** a scan of the diff for `/Users/` and email patterns finds nothing

### Requirement: S7 result is recorded in C3
The outcome of S7 SHALL be written into `docs/project-context.md` C3 as "Spike S7. Java language server", with tool versions, numbers per server, the Java 25 support result, a recommended default engine and a proposed rule for the `java-provider` scope. A spike SHALL NOT change a locked decision; the engine choice goes to the user.

#### Scenario: S7 recorded
- **WHEN** S7 finishes
- **THEN** C3 has the S7 block, and C9 and the other parts of the plan keep their text

### Requirement: Spike scripts for private repos have an anonymous mode
A spike script that the user runs on a private repo SHALL accept the repo path, and SHALL have an output mode that prints only numbers and counts, with no paths, symbol names, module names or package names.

#### Scenario: Anonymous run
- **WHEN** such a spike script runs with its anonymous flag on any repo
- **THEN** its output and saved file contain no path, symbol, module or package name

### Requirement: A move-symbol spike result is recorded with a recommendation
The outcome of S11 SHALL be written into `docs/project-context.md` A7 with the date, a pass or fail per case and engine, the request shapes that worked, and a recommendation for the next build order. The spike SHALL NOT add a tool, change `src/`, a locked decision or the current scope.

#### Scenario: S11 recorded
- **WHEN** S11 finishes
- **THEN** A7 has a "Spike S11 result" block with a pass or fail per case and engine, and a recommendation for the user, and no tool is added in `src/`

#### Scenario: Move shown reliable
- **WHEN** every case passes on an engine
- **THEN** the block recommends a tool item for the next build order for that engine, as a recommendation for the user only

### Requirement: A spike that edits files works in a throw-away copy
A spike that applies edits to files SHALL do it in a copy of the pinned repo made for the run, and SHALL leave the pinned clone unchanged.

#### Scenario: S11 run
- **WHEN** S11 applies a move
- **THEN** the edit is written to a fresh copy, `git -C <clone> status` is clean afterwards, and the copy is removed

### Requirement: S9 result is recorded in D7
The outcome of S9 (tsgo as the default on TS 6 workspaces) SHALL be written into `docs/project-context.md` D7 as "Spike S9 result", with tool versions, platforms, the numbers per engine and repo, a pass or fail verdict for each question (Linux, binary source and install size, tool parity, diagnostics and their cost, TS 6 configs that TS 7 does not accept) and the gate verdict. S9 SHALL NOT change `src/`, the root dependencies, the packed file list, a locked decision or the default engine; the switch goes to the user.

#### Scenario: S9 recorded
- **WHEN** S9 finishes
- **THEN** D7 has the S9 block with one verdict per question and the gate verdict, and §1 is unchanged

#### Scenario: Pack contents unchanged by the spike
- **WHEN** `npm pack --dry-run` runs before and after the S9 commit
- **THEN** both runs list the same files

#### Scenario: Baseline in the same session
- **WHEN** S9 measures tsgo on hono or typescript-eslint
- **THEN** the same result file has ts-ls numbers for that repo from the same session and platform

### Requirement: An extra-server spike result is recorded with a recommendation
The outcome of S19 SHALL be written into `docs/project-context.md` D10 with the date, a verdict per request of each probed extra server (works, empty, wrong or unsupported) with time and memory, a comparison of the ways to combine the answers of several servers, what a failing or slow extra server does to the answer, what a generic server path needs in the code, and a recommendation for the item `extra-servers` with a proposed shape. The spike SHALL NOT add a command, a config file or a change in `src/`, and SHALL NOT change a locked decision.

#### Scenario: S19 recorded
- **WHEN** S19 finishes
- **THEN** D10 has a "Spike S19 result" block with the verdicts, the numbers and a recommendation for the user, item 5 is marked done, and `git diff main -- src` is empty

#### Scenario: A locked decision would have to change
- **WHEN** the recommended shape for `extra-servers` needs a config file
- **THEN** the block says so as a point for the owner's decision, and the locked decision in section 1 is not edited

### Requirement: A spike installs extra language servers only into its scratch project
A spike that needs a language server that groot does not ship SHALL install it with a pinned version into a scratch project under the git-ignored spike cache. It SHALL NOT add it to the root `package.json` or install it globally, and it SHALL stop every server it started.

#### Scenario: S19 run
- **WHEN** S19 runs on a clean cache
- **THEN** it creates the scratch project, installs the pinned servers there, writes the result file, and leaves no language server process and no change in `git status` outside `spikes/results/`
