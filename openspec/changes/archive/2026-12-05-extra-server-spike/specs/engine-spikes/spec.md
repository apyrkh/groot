## ADDED Requirements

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
