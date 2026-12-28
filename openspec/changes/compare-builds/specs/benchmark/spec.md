## ADDED Requirements

### Requirement: Comparison of two builds
`bun bench/compare.ts` SHALL compare the build of a git ref (default `origin/main`) with the build of the checkout, on each repo given with `--repo`. It SHALL run the same calls with both builds, one after another, and choose them by a fixed rule. It SHALL report counts and median times without names, paths or text of the repo, unless `--show` is given.

#### Scenario: Same calls each time
- **WHEN** the script runs twice on the same commit of a repo
- **THEN** both runs use the same calls in the same order

#### Scenario: An answer differs
- **WHEN** one of the calls gives another text or exit code in the new build
- **THEN** the report counts it as a difference, `--show` prints both answers, and the exit code does not change

#### Scenario: A rename misses a place
- **WHEN** a real rename of the new build leaves out a place that the TypeScript 6 language service renames
- **THEN** the report counts it as wrong and the exit code is 1

#### Scenario: A refused rename
- **WHEN** the new build refuses a rename
- **THEN** the report counts it apart, not as wrong

#### Scenario: Renames that are not the same each time
- **WHEN** `--runs 20` is given and one of the 20 runs of a rename changes other files or other text
- **THEN** the report counts the rename as unstable and the exit code is 1

### Requirement: The compared repo stays as it is
The script SHALL work on a copy of the given repo and SHALL NOT write to the repo itself, also when a link in its `node_modules` points to a folder of the repo. It SHALL stop with an error that names the reason when tracked files have uncommitted changes or when a link points into the repo by an absolute path.

#### Scenario: Workspace links
- **WHEN** the repo is a monorepo whose `node_modules` has links to its own packages, and the script runs real renames
- **THEN** no file of the repo is changed

#### Scenario: Uncommitted changes
- **WHEN** a tracked file of the repo has changes that are not committed
- **THEN** the script stops before any call, with exit code 1
