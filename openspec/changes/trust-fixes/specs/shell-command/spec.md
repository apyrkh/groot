## ADDED Requirements

### Requirement: Worktree copies in name lookup
A name lookup SHALL use the workspace symbol search with the main checkout's copies left out (see workspace-symbol "Main checkout copies in a git worktree"), so one symbol seen through both checkouts is one match. When the name resolves to a file inside the root whose copy in the main checkout was left out (its twin):
- `refs` and `brief` SHALL ask for the references at the worktree's declaration and at the twin, keep the twin's answers that are inside the root, merge both and remove duplicates. A use outside the root found through the twin (a file of the main checkout) SHALL not be listed. No note.
- `rename` SHALL write nothing and exit 1 with the error `not renamed: imports in this worktree resolve to the main checkout's copy, <path>, so a rename here would miss uses; install dependencies in this worktree so the package resolves here, then rename again`, with `<path>` printed as every path outside the root. This holds with `--dry-run` too. A rename of a symbol with no twin SHALL work as before, in a worktree too.
- The same SHALL hold when the agent gives a place (`<file>:<line>`) in a linked worktree: `refs`, `brief` and `rename` SHALL then run the name search too, to find the twin. In a checkout that is not a linked worktree, no search SHALL be added.
- `def`, `hover` and `impl` SHALL answer as usual.

#### Scenario: Definition from a worktree
- **WHEN** a worktree at `<main>/.claude/worktrees/x` has no own install, the main checkout links the workspace package `@acme/domain`, and `groot def homeTitle` runs in the worktree
- **THEN** the answer is the definition in `packages/domain/src/home.ts`, with no list, and the exit code is 0, on tsgo and on typescript-language-server

#### Scenario: References from a worktree
- **WHEN** `groot refs homeTitle` runs in that worktree, and the main checkout's own app uses `homeTitle` too
- **THEN** the uses in the worktree's app are listed, no file of the main checkout is listed, there is no note, and the exit code is 0, on tsgo and on typescript-language-server

#### Scenario: Rename from a worktree
- **WHEN** `groot rename homeTitle titleOf` runs in that worktree
- **THEN** no file changes, stderr is the `not renamed:` line, and the exit code is 1

#### Scenario: A place in a worktree
- **WHEN** `groot rename homeTitle titleOf packages/domain/src/home.ts:5 --dry-run` runs in that worktree
- **THEN** no file changes, stderr is the `not renamed:` line, and the exit code is 1; `groot refs homeTitle packages/domain/src/home.ts:5` lists the worktree app's uses

#### Scenario: Rename without a twin in a worktree
- **WHEN** `groot rename page render` runs in that worktree (`page` has no copy loaded from the main checkout)
- **THEN** the rename is done as in a plain checkout and the exit code is 0

#### Scenario: Worktree with its own install
- **WHEN** the worktree links the package in its own `node_modules` and `groot refs homeTitle` runs
- **THEN** the uses in the worktree's app are listed, and `groot rename homeTitle titleOf` renames as in a plain checkout

### Requirement: Declaration first
When the exact matches of a name (after "Worktree copies in name lookup", one per name and file, from a search that was not cut) are exactly one top-level declaration of tier 1 (exported, outside test files; see "Ranking and list") and one or more members, and no other match, `def` (also with `--type`), `refs`, `brief` and `hover` SHALL answer for the top-level declaration, as for one match, with exit code 0. A member is a match of kind method, property, field or enum member; a top-level declaration is a match that is not a member and has no container (see workspace-symbol "Member and top-level data"). The same rule SHALL hold for the declarations of a name in one given file. After the answer, one last line SHALL name the members by rank (see "Ranking and list"), at most 3, each as `<name as found> → <ready command>` with the user's flags kept, joined by `; `: `also members: <m1> → <cmd1>; <m2> → <cmd2>; <m3> → <cmd3>`, then `; +<n> more → groot symbols <name>` when more exist. With one member the line starts `also a member: `. `rename` and `impl` SHALL keep the list.

#### Scenario: Function and properties
- **WHEN** `hiddenIds` is a top-level function in `src/a.ts`, and a property of the interfaces `Filters` (line 2) and `Prefs` (line 5) in `src/b.ts`, and `groot def hiddenIds` runs
- **THEN** the answer is the function's definition with its body, the last line is `also members: Filters.hiddenIds → groot def hiddenIds src/b.ts:2; Prefs.hiddenIds → groot def hiddenIds src/b.ts:5`, and the exit code is 0

#### Scenario: Flags kept in the note
- **WHEN** `groot refs hiddenIds --no-snippets` runs on the same files
- **THEN** the references of the function are printed and the note's commands end with `--no-snippets`

#### Scenario: More than three members
- **WHEN** the function has 5 same-named members and `groot def hiddenIds` runs
- **THEN** the note shows 3 members, then `+2 more → groot symbols hiddenIds`

#### Scenario: Two top-level declarations
- **WHEN** `hiddenIds` is a top-level function in two files and a property in a third, and `groot def hiddenIds` runs
- **THEN** the list of 3 matches is printed and the exit code is 2

#### Scenario: A local in a test is not the declaration
- **WHEN** the matches are a `const exists` inside a `test(…)` callback (no container, tier 3) and two interface properties
- **THEN** the list is printed and the exit code is 2

#### Scenario: A namespace function is not a member
- **WHEN** the matches are a top-level function and a function inside a namespace
- **THEN** the list is printed and the exit code is 2

#### Scenario: Rename keeps the list
- **WHEN** `groot rename hiddenIds hiddenKeys` runs on the function and the properties
- **THEN** nothing is written, the list is printed and the exit code is 2

### Requirement: Answers for flags of other tools
Flags that agents bring from other tools SHALL get the groot answer, instead of `unknown flag "<flag>"; run groot --help`:
- `--include`, `--exclude`, `--exclude-dir`, `-g`, `--glob` (with or without `=<value>`) SHALL be an error (exit 1, nothing runs): `groot grep has no <flag>: tests are left out unless --tests, and a path narrows the search: groot grep <pattern> <path>`.
- `--no-tests` given to `grep`, and `--body` given to `def`, ask for what groot does by default. They SHALL be accepted with no error and no note, and the answer SHALL be the one without them. Given together with their opposite (`--tests`, `--no-body`), they SHALL be the error `--<a> and --<b> cannot be used together`.
Any other unknown flag SHALL keep the current error.

#### Scenario: Include glob
- **WHEN** `groot grep foo --include=*.ts` runs
- **THEN** stderr is `groot: groot grep has no --include: tests are left out unless --tests, and a path narrows the search: groot grep <pattern> <path>` and the exit code is 1

#### Scenario: Exclude tests
- **WHEN** `groot grep foo src -g '!*.test.*'` runs
- **THEN** stderr names `-g` and the groot way, and the exit code is 1

#### Scenario: No tests
- **WHEN** `groot grep foo --no-tests` runs
- **THEN** the answer is that of `groot grep foo`, stderr is empty, and the exit code is that of `groot grep foo`

#### Scenario: Body for def
- **WHEN** `groot def compose --body` runs
- **THEN** the answer is that of `groot def compose` and stderr is empty

#### Scenario: Other unknown flag
- **WHEN** `groot grep foo --colour` runs
- **THEN** stderr is `groot: unknown flag "--colour"; run groot --help`

### Requirement: Alternation hint in grep
When `groot grep` runs a regex pattern (no `-F`) that holds `\|` and finds no hits, the answer SHALL be `no hits`, then one line: `(in groot grep | is the alternation and \| is a literal |; try: groot grep '<pattern>' …)`, where the suggested command is the same command with every `\|` in the pattern replaced by `|` (paths and flags kept). The pattern SHALL not be rewritten: with hits, or with `-F`, nothing changes. The exit code stays 0.

#### Scenario: Basic-grep alternation
- **WHEN** `groot grep 'createStore\|useStore' src` runs and no line holds the literal text
- **THEN** stdout is `no hits` and the hint line with `groot grep 'createStore|useStore' src`, and the exit code is 0

#### Scenario: Literal bar with hits
- **WHEN** `groot grep 'a \|\| b' src` runs and a line holds `a || b`
- **THEN** the hit is printed and there is no hint

## MODIFIED Requirements

### Requirement: Never guess
groot SHALL never choose among several matches, for any command (`refs`, `def`, `rename`), whatever the tiers, with one exception: "Declaration first", for the read commands it names (one top-level declaration and only members). Several matches SHALL otherwise print the list (see "Ranking and list") and exit 2, with nothing written. One symbol seen through two checkouts is one match (see "Worktree copies in name lookup"), not a choice. With a file and no line, several declarations of the name in that file, or matches in that file that resolve to more than one definition, SHALL be listed the same way. `rename` SHALL never use the exception: a write needs an exact target. `mv` takes paths only and SHALL behave as `lsp_move_file`.

#### Scenario: One exported, one local
- **WHEN** `HonoRequest` is an exported class in `src/request.ts` and a non-exported type in `src/client/types.ts`, and `groot refs HonoRequest` runs
- **THEN** both ready commands are listed, `groot refs HonoRequest src/request.ts:<line>` first, nothing else is printed, and the exit code is 2

#### Scenario: Two exported
- **WHEN** a name is exported in two non-test files and `groot def <name>` runs
- **THEN** both ready commands are listed and the exit code is 2

#### Scenario: Only in tests
- **WHEN** every match of a name is in test files
- **THEN** the list is printed and the exit code is 2

#### Scenario: Rename with one exported match and a test match
- **WHEN** a name is exported in one source file and declared again in a test file, and `groot rename <name> <new>` runs
- **THEN** nothing is written, both ready commands are listed, the source match first, and the exit code is 2

#### Scenario: Rename of a declaration with members
- **WHEN** a name is one top-level function and one interface property, and `groot rename <name> <new>` runs
- **THEN** nothing is written, both ready commands are listed, and the exit code is 2
