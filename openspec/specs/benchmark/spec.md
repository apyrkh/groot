# benchmark Specification

## Purpose
The scripted benchmark measures, per task, how many tokens, requests and turns a groot flow and a baseline flow need, and checks that location answers are complete against an `rg -w` oracle.

## Requirements

### Requirement: Flows per task
Each benchmark task SHALL hold one or more named flows. Every task SHALL have a `groot` flow and a `baseline` flow. A flow is an ordered list of steps; each step is one tool call with its call text, its output text, the tool it uses (a groot tool name, `rg`, `fd`, `Read`, `Edit`, or a compiler call) and its turn number. A task MAY hold more flows (for example a groot flow with a new option) under other names. The results JSON SHALL keep each flow's steps, so every count can be checked by hand.

#### Scenario: Two flows recorded
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** every task in the results JSON has a `groot` and a `baseline` flow, each with its steps, tokens, requests and turns

### Requirement: Requests and turns
For each flow the benchmark SHALL report `requests`, the number of steps, and `turns`, the highest turn number. A step SHALL start a new turn only when its input depends on an earlier output (a position or file list from `rg`, a total from a page header, a file that an Edit must have read first). Steps that do not depend on each other SHALL share a turn. Every page of a paged answer and every repeat call SHALL count as a request. The benchmark SHALL print requests and turns per side for every task, and totals per side for the C7 task set (tasks 1-26) and for all tasks.

#### Scenario: Paged references
- **WHEN** a references answer says `(showing 1-30)` of 69 refs
- **THEN** the groot flow has 3 requests in 2 turns: the first page, then the other two pages together

#### Scenario: Rename baseline
- **WHEN** the baseline renames a name found in 4 files
- **THEN** its flow has 9 requests in 3 turns: one `rg`, 4 Reads together, then 4 Edits together

### Requirement: groot flow follows the answer
The `groot` flow SHALL do what the answer tells the agent to do to reach a full answer. It SHALL page until all results are shown. When the answer ends with `not searched:` lines and says to repeat the call, the flow SHALL repeat it up to the number of calls the answer names. When the answer says to search those files as text, the flow SHALL add one `rg -w` step over them. These steps SHALL count in tokens, requests and turns.

#### Scenario: Not-searched note
- **WHEN** a references answer ends with `not searched:` lines and says one more call loads the rest
- **THEN** the groot flow makes that call, and the task shows one more request and one more turn

### Requirement: Completeness against rg
For each task whose answer is a set of places (references and rename), the benchmark SHALL compute an oracle file set with `rg -w <name>` over the whole workspace, limited to the task's file globs and to files that `rg` does not ignore. It SHALL sort each oracle file into one class:
- **found**: the groot flow's final answer lists the file;
- **named**: the answer names it as `not searched`;
- **explained**: the committed notes file lists it for this task with a reason that it is not a reference;
- **known miss**: the notes file lists it as a real miss with a cause;
- **unexplained**: none of the above.

Files that groot lists and `rg` does not find SHALL be reported as groot-only, for information. The baseline flow's file set SHALL be checked against the same oracle and its misses and false hits (explained files it returns) reported. The check SHALL work on files, not lines.

#### Scenario: Comment mention
- **WHEN** `rg -w` finds the name only in a comment of a file, and the notes file lists that file for the task as "comment"
- **THEN** the file is `explained` and the run does not fail

#### Scenario: Silent miss
- **WHEN** a test file uses the symbol, groot neither lists it nor names it as `not searched`, and the notes file does not list it
- **THEN** the run prints the file with up to 3 of its `rg` lines as `unexplained` and exits with an error

### Requirement: Reviewed notes file
The notes file SHALL be committed, keyed by task id and file path, and every entry SHALL have a kind (`not-a-ref` or `known-miss`) and a short reason. An entry that no longer matches a file in the `rg`-only set of its task SHALL be reported as stale, and the run SHALL exit with an error. Known misses SHALL be printed on every run and counted in the summary.

#### Scenario: Fixed miss
- **WHEN** groot now finds a file that the notes list as `known-miss`
- **THEN** the run reports the entry as stale and exits with an error until the entry is removed

### Requirement: Test-layout tasks
The benchmark SHALL include tasks on a generated workspace where tests sit in layouts that the TS provider does not know by name: a test folder with an unlinked test tsconfig, a `__tests__` folder left out of `tsconfig.json` with no test config, a root folder with its own `tsconfig.json` that nothing references, and a plain script file. Each layout SHALL hold a file that uses the task's symbol. The completeness check SHALL run on references and on a rename `dryRun` for this workspace.

#### Scenario: Unknown layout
- **WHEN** the test-layout tasks run
- **THEN** every layout file that uses the symbol is `found`, `named` or a `known-miss`, and none is `unexplained`

### Requirement: Comparable token numbers
The per-task token numbers of tasks 1-26 and the existing summary keys (`tasks1to11`, `tasks1to11LikeForLike`, `all`, `allLikeForLike`) SHALL be computed over tasks 1-26 only, as before. The oracle `rg` calls SHALL NOT count in any flow. New tasks SHALL be summed in new summary keys only.

#### Scenario: C7 numbers unchanged
- **WHEN** the benchmark runs on the pinned clones with no change to `src/`
- **THEN** the tokens of tasks 1-26 and the four existing summary values equal those in the last committed results

### Requirement: Java tasks
The benchmark SHALL include Java tasks on `mockito/mockito` at commit `32938e6e79f1a650fff2ffe099a10b2c5cd7aee8` (tag `v5.25.0`, Gradle, the S7b repo), cloned into `spikes/.cache/mockito`:
- references of the interface `MockMaker`, with the completeness oracle over every `.java` file of the repo;
- references of the class `Mockito`, with the oracle limited to `mockito-integration-tests/junit-jupiter-parallel-tests` (where S7b found 2 real misses; the whole repo has about 650 files that name `Mockito` only in imports, Javadoc or strings).

Before the tasks, the benchmark SHALL repeat an untimed call until the server is no longer importing; those calls SHALL NOT count in any flow. The tasks SHALL be skipped with a message when the clone or jdtls is missing, and fail when the clone is at another commit. Their tokens SHALL be summed in a new summary key only. The 3 real misses of S7b (`mockito-integration-tests/extensions-tests/src/test/java/org/mockitousage/plugins/donotmockenforcer/DoNotmockEnforcerTest.java` for `MockMaker`, `NestedParallelTest.java` and `ParallelBugTest.java` in `junit-jupiter-parallel-tests/src/test/java/org/mockito/` for `Mockito`) SHALL each end as `found`, `named`, or a `known-miss` whose reason names a checked cause.

#### Scenario: Known S7b misses
- **WHEN** the benchmark runs on the pinned mockito clone with jdtls
- **THEN** none of the 3 files is `unexplained`, and the run exits 0

#### Scenario: No jdtls
- **WHEN** jdtls is not installed
- **THEN** the Java tasks are skipped with a message and the other tasks run as before

### Requirement: One-call tasks
The benchmark SHALL include tasks for the one-call options, on the pinned hono and click clones:

- 33: body of `compose` from its call site in `src/hono-base.ts` (`lsp_definition` with `body`);
- 34: body and users of `mergePath` in `src/utils/url.ts` (`symbol_brief` with `body`);
- 35: body of `augment_usage_errors` from its call site in `src/click/core.py` (`lsp_definition` with `body`);
- 37 and 38: the functions that use `mergePath` (hono) and `augment_usage_errors` (click) (`lsp_references`).

Tasks 33-35 SHALL have a `groot-before` flow with the calls the agent needs without this change (the same groot call without `body`, plus a Read of the body's lines). Their baseline SHALL be `rg -n -w` and a Read by the bench's read rule. The baseline of tasks 37 and 38 SHALL be `git grep -n -p -w <name>`, which prints the enclosing function line of each hit. The tokens of these tasks SHALL be summed in a new summary key only.

The references flow SHALL page by the range in the answer's header, not by a fixed page size.

#### Scenario: Body saves a turn
- **WHEN** task 33 runs
- **THEN** its `groot` flow has 1 request in 1 turn, and its `groot-before` and `baseline` flows each have 2 requests in 2 turns

#### Scenario: Default page
- **WHEN** a references task has 69 refs
- **THEN** its `groot` flow has 1 request, because the default page is 100
