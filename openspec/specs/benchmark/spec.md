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
For each flow the benchmark SHALL report `requests`, the number of steps, and `turns`, the highest turn number. A step SHALL start a new turn only when its input depends on an earlier output (a position or file list from `rg`, a total from a page header, a file that an Edit must have read first). Steps that do not depend on each other SHALL share a turn. Every page of a paged answer SHALL count as a request. The benchmark SHALL print requests and turns per side for every task, and totals per side for the C7 task set (tasks 1-26) and for all tasks.

#### Scenario: Paged references
- **WHEN** a references answer says `(showing 1-100)` of 269 refs
- **THEN** the groot flow has 3 requests in 2 turns: the first page, then the other two pages together

#### Scenario: Rename baseline
- **WHEN** the baseline renames a name found in 4 files
- **THEN** its flow has 9 requests in 3 turns: one `rg`, 4 Reads together, then 4 Edits together

### Requirement: groot flow follows the answer
The `groot` flow SHALL do what the answer tells the agent to do to reach a full answer. It SHALL page until all results are shown. When the answer says to search files as text, the flow SHALL add one `rg -w` step over them. These steps SHALL count in tokens, requests and turns.

#### Scenario: Not-searched note
- **WHEN** a references answer ends with `not searched:` lines
- **THEN** the groot flow adds one `rg -w` step over these files, and the task shows one more request and one more turn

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
The token numbers of the tasks SHALL be measured again on the command API and committed as a new results file; the last results of the typed tools SHALL stay committed under their own name. Summary keys SHALL be computed over the same task sets as before (tasks 1-26, and the new-task keys), so the task sets stay comparable while the numbers are new. The oracle `rg` calls SHALL NOT count in any flow.

#### Scenario: C7 numbers unchanged
- **WHEN** the benchmark runs on the pinned clones with no change to `src/`
- **THEN** the tokens of tasks 1-26 and the summary values equal those in the last committed results of the command API

### Requirement: One-call tasks
The benchmark SHALL include tasks for the one-call options, on the pinned hono clone:

- 33: body of `compose` from its call site in `src/hono-base.ts` (`def` with `body`);
- 34: body and users of `mergePath` in `src/utils/url.ts` (`brief` with `body`);
- 37: the functions that use `mergePath` (`refs`).

Tasks 33-34 SHALL have a `groot-before` flow with the calls the agent needs without this change (the same groot call without `body`, plus a Read of the body's lines). Their baseline SHALL be `rg -n -w` and a Read by the bench's read rule. The baseline of task 37 SHALL be `git grep -n -p -w <name>`, which prints the enclosing function line of each hit. The tokens of these tasks SHALL be summed in a new summary key only. The stored rows of the removed click tasks 35 and 38 stay in the results as history.

The references flow SHALL page by the range in the answer's header, not by a fixed page size.

#### Scenario: Body saves a turn
- **WHEN** task 33 runs
- **THEN** its `groot` flow has 1 request in 1 turn, and its `groot-before` and `baseline` flows each have 2 requests in 2 turns

#### Scenario: Default page
- **WHEN** a references task has 69 refs
- **THEN** its `groot` flow has 1 request, because the default page is 100

### Requirement: Agent A/B arms
The benchmark SHALL include an agent A/B test that runs a real coding agent (Claude Code, headless) on fixed tasks in these arms:
- `plain`: the agent's default tools, no extra guidance, and no `rg` or `fd` on the agent's shell path;
- `plain+groot`: as `plain`, plus the built `groot` command on the agent's shell path;
- `rich`: the default tools, `rg` and `fd` on the path, and a short generic guidance text from the repo appended to the system prompt;
- `rich+groot`: as `rich`, plus the built `groot` command on the agent's shell path;
- `plain+groot+instr`: as `plain+groot`, plus groot's instructions block as the project `CLAUDE.md` of the repo copy;
- `rich+groot+instr`: as `rich+groot`, plus the same `CLAUDE.md`.

No arm SHALL have an MCP server. The guidance text SHALL be committed in the repo, SHALL only describe how to search and read with `rg`, `fd` and line ranges, and SHALL NOT name groot. The instructions arms SHALL use the generated instructions block file (`skills/groot/shell-instructions.md`) unchanged. A campaign SHALL run the four original arms unless arms are named. All arms of one campaign SHALL use the same agent version, model and effort level, and these SHALL be recorded in the results.

#### Scenario: Four arms per task
- **WHEN** a campaign runs a task with 1 repeat and names no arms
- **THEN** it makes exactly one run in each of the four original arms, and each run records its arm, model and agent version

#### Scenario: Plain has no rg
- **WHEN** an agent in a `plain` arm runs `rg` in its shell
- **THEN** the command is not found, the same as on a machine without ripgrep

#### Scenario: groot on the path
- **WHEN** an agent in a `+groot` arm runs `groot --version` in its shell
- **THEN** it prints the version of the built groot, and in a `plain` or `rich` arm the command is not found

#### Scenario: Instructions arm
- **WHEN** a run in `plain+groot+instr` starts
- **THEN** the repo copy holds a committed `CLAUDE.md` equal to the instructions block file, and the agent's diff after the run does not include it

#### Scenario: groot calls counted
- **WHEN** an agent in a `+groot` arm runs `groot refs mergePath` in its shell
- **THEN** the run's tool counts list it as `groot:refs`; a stored transcript of an earlier campaign with `mcp__groot__groot` calls is still counted the same way

### Requirement: Run isolation
Each run SHALL start in a fresh copy of the task's pinned repo, outside the user's home and outside the groot repo, so no parent folder adds instructions. Each run SHALL load no user-level settings, instructions (CLAUDE.md), auto memory, hooks, plugins, skills or slash commands, and SHALL load no MCP server. The only project instruction file SHALL be the instructions block in the `+instr` arms. Isolation SHALL use the agent's CLI flags and environment only, and SHALL NOT change the user's login, credentials or config files. Every run SHALL check the session's start event (MCP servers and tool names) against its arm, and SHALL stop and be marked `invalid` when they differ; an invalid run SHALL NOT count in any result. The harness SHALL have a zero-cost isolation probe that sends a session to a local fake API (no network to any model) and asserts that the first request holds no user instructions, no MCP tool, the guidance text only in `rich` arms, and the instructions block only in `+instr` arms.

#### Scenario: Stray MCP server
- **WHEN** a session in any arm starts with any MCP server connected
- **THEN** the harness stops that run, marks it `invalid`, and leaves it out of every result

#### Scenario: Probe before spending
- **WHEN** the isolation probe runs
- **THEN** no model is called, and it fails if the first request of any arm holds a user instruction file, a skill list or an MCP tool

#### Scenario: Block reaches the model
- **WHEN** the isolation probe runs the `+instr` arms
- **THEN** it fails unless their first request holds the instructions block, and it fails if any other arm's request holds it

### Requirement: A/B tasks with automatic checks
The A/B test SHALL have 5 to 15 tasks on the pinned clones (hono and typescript-eslint), including a real JS/TS project, covering find, explain, refactor and fix. Each task SHALL have a fixed prompt, an optional setup step (for example a committed bug to fix), an automatic check, and a committed reference solution. A check SHALL be one of: an expected answer read from a final `ANSWER:` block of the agent's reply, a script over the files the agent left, or the repo's own tests and typecheck. A self-test SHALL run every check, with no model, on the start state (it MUST fail) and on the reference solution (it MUST pass). The click (Python) and mockito (Java) tasks were removed on 2026-12-05; their stored results stay as history.

#### Scenario: Self-test
- **WHEN** the self-test runs
- **THEN** every task's check fails on the start state and passes on its reference solution, or the self-test exits with an error naming the task

#### Scenario: Overloaded name in a rename
- **WHEN** an agent renames the `mergePath` of `src/utils/url.ts` in hono and also renames the unrelated `mergePath` of `src/client/utils.ts`
- **THEN** the check fails

### Requirement: Per-run metrics
For each run the harness SHALL record: correctness (pass or fail of the check, the primary metric), the agent's turn count, tool calls by tool (groot tools by name, shell calls by their first command such as `rg`, `grep`, `fd`, `find`, `sed`, file Read, Edit and Write, subagent calls marked), input, output, cache-write and cache-read tokens, the cost in $ reported by the agent, wall time, and the stop reason (done, budget, timeout, error). Raw transcripts SHALL be kept on disk for review and SHALL NOT be committed.

#### Scenario: Metrics from a transcript
- **WHEN** a run ends
- **THEN** its record holds every metric above, read from the agent's JSON stream, and the raw stream is saved under an ignored folder

### Requirement: Budget cap and dry run
Each campaign SHALL have a hard budget cap in $. The harness SHALL keep a ledger of the spent $ per campaign that survives a restart, SHALL give each run a per-run cap no larger than what is left of the campaign cap minus a safety margin, and SHALL start no run once the spent $ plus the margin reaches the cap. A dry run SHALL list every planned run with its full command and environment changes, run the setup steps and the self-test, print the cost estimate, and start no agent session. A full run SHALL need an explicit confirmation flag in addition to the cap.

#### Scenario: Cap reached
- **WHEN** the ledger shows $4.75 spent of a $5 cap and the margin is $0.30
- **THEN** the harness starts no further run and reports the campaign as stopped by the cap

#### Scenario: Dry run
- **WHEN** the harness runs with the dry-run flag
- **THEN** no agent session starts, and the output lists every planned run and the estimated cost

### Requirement: Report by baseline
The A/B report SHALL compare `plain+groot` and `plain+groot+instr` only with `plain`, and `rich+groot` and `rich+groot+instr` only with `rich`; it SHALL NOT pool or average across the two baselines. Per task and arm it SHALL give the pass count out of the repeats, and the median and the min-max spread of cost, turns, tool calls, tokens and wall time. Committed results SHALL hold no local paths, user names or other private data, and SHALL name the agent version, model, effort, repo commits and run date.

#### Scenario: Two tables
- **WHEN** the report is written
- **THEN** it has one comparison for the plain baseline and one for the rich baseline, and no number that mixes them

#### Scenario: Instructions arm in its baseline
- **WHEN** a campaign ran `plain+groot+instr`
- **THEN** its rows are in the plain table, next to `plain` and `plain+groot`

#### Scenario: No private data
- **WHEN** the committed results JSON is searched for the user's home path or git user name
- **THEN** nothing is found

### Requirement: Rerun campaign against stored baselines
The A/B harness SHALL have a `rerun` campaign: the `noisy` tasks plus `hono-rename` and `hono-callers`, 5 repeats, one default arm `plain+groot+instr`, a campaign cap of $3. Without `--arms` it SHALL plan 25 runs. Its report SHALL take the plain baselines from the stored results files instead of re-running them, and SHALL show the groot use rate per task (runs with at least one groot call, and the tools called) before turns, tool calls, tokens, cost and wall time.

#### Scenario: Plan
- **WHEN** the dry run of the `rerun` campaign runs with no `--arms`
- **THEN** it lists 25 runs, all in the arm `plain+groot+instr`, with an estimate within the cap

#### Scenario: Report order
- **WHEN** the `rerun` report is built
- **THEN** the use-rate table comes first, and the comparison table shows `plain` and `plain+groot+instr` rows for each task

### Requirement: File move A/B task
The A/B test SHALL have a task `hono-move-url` on the pinned hono clone: move `src/utils/url.ts` to `src/http/url.ts` and keep everything working. The prompt SHALL state the goal like a user would and SHALL NOT name a tool. The check SHALL pass only when: `src/utils/url.ts` does not exist and `src/http/url.ts` does; no source file under `src/` or `benchmarks/` imports the old path; the `./utils/url` entry of `jsr.json` points to the new file; `tsc -p tsconfig.build.json --noEmit` passes; and the url, hono and route-helper tests pass. The reference solution SHALL be a committed patch. The task SHALL run in the `plain` and `plain+groot+instr` arms, 5 repeats each, `sonnet`, Claude Code; spend needs the user's OK.

#### Scenario: Old import left
- **WHEN** an agent moves the file but leaves `benchmarks/query-param/src/bench.mts` importing `../../../src/utils/url`
- **THEN** the check fails and names that file

#### Scenario: Reference passes
- **WHEN** the reference patch is applied to a fresh copy
- **THEN** the check passes

### Requirement: Import fix A/B task
This task is a historical record: `lsp_fix_imports` was removed in v0.7 (change `fix-imports-verdict`), so the task and its results stay only as the data behind that verdict, and no campaign other than `imports` SHALL run it. The A/B harness SHALL know a pinned `vuejs/core` clone (`vue`, SHA `ce70d74e973e9a0e48af3d828955d592a0dfb979`, installed with the repo's pnpm version, `--frozen-lockfile --ignore-scripts`), set up like the other pinned repos. The A/B test SHALL keep a task `vue-fix-imports` on it. Its setup SHALL commit a code move: in `packages/runtime-core/src`, the prop validation code of `componentProps.ts` (from `function getType` to the end of the file) moves to a new file `componentPropsValidation.ts`, `validateProps` and the type `PropConstructor` become exported, and no import is added or removed anywhere. The prompt SHALL state the goal like a user would and SHALL NOT name a tool: "I moved the prop validation code (`validateProps` and the functions it uses) from `packages/runtime-core/src/componentProps.ts` to the new file `packages/runtime-core/src/componentPropsValidation.ts`, but I did not fix the imports. Fix the imports in both files so that `pnpm check` passes. Do not change any other code." The check SHALL pass only when:
- `tsc --noEmit` on the root `tsconfig.json` passes (this includes `noUnusedLocals`);
- only those two files changed, and in both, the text without import declarations equals the setup text;
- every import of `componentPropsValidation.ts` is from `@vue/shared`, `@vue/reactivity` or a relative path inside `packages/runtime-core/src` (no `@vue/runtime-dom`, `@vue/runtime-test`, `@vue/vue`, `vue`, `@vue/runtime-core` or other package);
- the prop tests pass (`vitest run packages/runtime-core/__tests__/componentProps.spec.ts`).
The reference solution SHALL be a committed patch. The task SHALL run in the `plain` and `plain+groot+instr` arms, 5 repeats each, `sonnet`, Claude Code, in its own campaign; spend needs the user's OK. The report SHALL give the groot use rate, then turns, tool calls, tokens, $ and wall time, then the pass rate as a guard.

#### Scenario: Wrong module picked
- **WHEN** an agent imports `camelize` from `@vue/runtime-dom` in the new file
- **THEN** the check fails and names that import

#### Scenario: Code changed
- **WHEN** an agent also changes a line of `validateProp`
- **THEN** the check fails and names the file

#### Scenario: Reference passes
- **WHEN** the reference patch is applied to a fresh copy after the setup
- **THEN** the check passes, and a copy with only the setup fails

### Requirement: Flows of the command API
A `groot` flow of the token benchmark SHALL run the built `groot` command with a command line, starting from the name of the symbol as the baseline flow does (not from a known file and line, unless the task gives them). Each call SHALL be counted as the shell line `groot <command>` plus its output. When a name has several matches, the flow SHALL count the list and the second call that picks one. The benchmark SHALL report the size of the instructions block and SHALL count it once in the totals, in place of the tool list and the server instructions of earlier results.

Results that were measured with the typed tools, or over MCP, SHALL be kept as dated history and SHALL be marked so in `docs/BENCHMARKS.md` and in the results files. They SHALL NOT be mixed into a total with new results.

#### Scenario: A flow step
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** every step of a `groot` flow records the tool (`groot`), the command line and the answer text

#### Scenario: A name with two matches
- **WHEN** a task's symbol name has two matches
- **THEN** its `groot` flow has two requests in two turns: the list, then the ready command

#### Scenario: Old numbers stay apart
- **WHEN** the benchmark docs are read
- **THEN** every table measured on the typed tools or over MCP says so in its heading, and no total adds old and new rows

### Requirement: Noisy A/B tasks (TS)
The A/B test SHALL have noisy tasks: tasks where a text search for the symbol's name returns many lines that are not uses of that symbol (a common method name in several classes, overloads, aliased imports or re-exports, or a same-named symbol in another package). The plain-arm pilot result of every noisy task SHALL be recorded with its pass count, cost and agent version. The prompt SHALL state the goal like a user would and SHALL NOT name a tool. The reference answer of a find task SHALL be checked against groot's references output and read by hand.

#### Scenario: Unrelated same-named function
- **WHEN** an agent renames the `getTypeName` of `packages/type-utils` and also changes the `getTypeName` of `packages/website`
- **THEN** the check fails

### Requirement: Usage scan counts
`bench/usage-scan.ts` SHALL scan local Claude Code transcripts and print counts only. It SHALL NOT print transcript text, prompts, file paths or project names (unless `--names` is given). For each project and in total it SHALL count:

- per groot command: calls; calls piped into `head`, `tail`, `rg` or `grep`; calls with `2>/dev/null`;
- groot share of TS/JS navigation, in total and per UTC day: read-like (groot `def`, `outline`, `at` against the Read tool and the shell reads `cat`, `sed -n`, `head`, `tail` on TS/JS files), search-like (groot `grep`, `refs`, `symbols` against `rg` and `grep`), check-like (`groot check` against `tsc` and typecheck scripts);
- "several matches" lists found in the result text of a groot call, and for each list the next 1 to 3 tool calls of the same agent, as one of: ran a command the list suggested; read or searched by hand (a read of a file named in the list, or a search for the name); nothing related;
- per groot command, the calls that name a file and are followed, in a later part of the same Bash call or within the next 1 to 3 tool calls of the same agent, by a read of the same file (the Read tool, `cat` or `sed -n`);
- whole-file reads of TS/JS files: `cat <file>`, the Read tool without `offset` and `limit`, and `sed -n 1,<N>p <file>`;
- range reads of a TS/JS file (`sed -n <a>,<b>p` with a > 1, `head -n`, `tail -n`, the Read tool with `offset`) that follow, within the next 1 to 3 tool calls of the same agent, a groot call whose result text names the same file;
- `rg` and `grep` calls whose pattern is one bare identifier and whose path is a folder or missing (a search for the uses of a symbol by hand);
- the duration of Bash calls that hold only groot commands (the time from the tool call to its result), as a median and a p90, labelled as an estimate.

A list SHALL be found by the text of the shell answer (`N matches for "<name>"; … run one:`). A "next call" SHALL be a tool call of the same transcript file (the main thread or one subagent), in order.

#### Scenario: A list and a fallback
- **WHEN** a groot call returns a "several matches" list and the next call is `rg` for the same name
- **THEN** the scan counts one list and one "read or searched by hand"

#### Scenario: A list and the suggested command
- **WHEN** the next call runs `groot def <name> <place>` with a place from the list
- **THEN** the scan counts one "ran a suggested command"

#### Scenario: Same-file read after outline
- **WHEN** `groot outline src/a.ts` is followed within 3 calls by `sed -n '10,40p' src/a.ts`
- **THEN** the scan counts one same-file read for `outline`

#### Scenario: Whole-file read
- **WHEN** a call runs `cat src/a.ts`, another uses the Read tool on `src/b.tsx` without a range, and a third runs `sed -n 1,400p src/c.ts`
- **THEN** the scan counts three whole-file reads

#### Scenario: Range read after a groot answer
- **WHEN** a groot call's result names `src/a.ts:40` and the next call runs `sed -n 30,60p src/a.ts`
- **THEN** the scan counts one range read after a groot answer

#### Scenario: Bare identifier over a folder
- **WHEN** a call runs `rg -n mergePath src` and another runs `rg "foo\(" src/a.ts`
- **THEN** the scan counts one bare-identifier search

#### Scenario: Output holds counts only
- **WHEN** the scan runs on a transcript whose commands hold file paths and prompts
- **THEN** no path, prompt or command text appears in the output

### Requirement: Usage scan project filter
`--project <text>` SHALL select the project folders whose name contains the text. The filters `groot` and `groot-mcp` SHALL select the folders whose name ends in `-groot` or `-groot-mcp` (the repository was renamed in D11), and no other folder, such as one that ends in `-groot-foo`.

#### Scenario: Both folder keys
- **WHEN** the root holds `-a-b-groot-mcp` and `-a-b-groot` and `--project groot-mcp` is given
- **THEN** both folders are scanned

#### Scenario: An unrelated folder
- **WHEN** the root holds `-a-b-groot-foo` and `--project groot` is given
- **THEN** that folder is not scanned

### Requirement: Pinned clones
The clones that the benchmark reads SHALL be in `bench/.cache/`, which git ignores. `bench/README.md` SHALL give the repository, the commit and the setup commands of each clone. A script that finds no clone SHALL name that file.

#### Scenario: Clone missing
- **WHEN** `bun bench/tokens.ts` runs with no hono clone
- **THEN** its tasks are skipped with one line that points to `bench/README.md`
