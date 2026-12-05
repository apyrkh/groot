## MODIFIED Requirements

### Requirement: One-call tasks
The benchmark SHALL include tasks for the one-call options, on the pinned hono clone:

- 33: body of `compose` from its call site in `src/hono-base.ts` (`lsp_definition` with `body`);
- 34: body and users of `mergePath` in `src/utils/url.ts` (`symbol_brief` with `body`);
- 37: the functions that use `mergePath` (`lsp_references`).

Tasks 33-34 SHALL have a `groot-before` flow with the calls the agent needs without this change (the same groot call without `body`, plus a Read of the body's lines). Their baseline SHALL be `rg -n -w` and a Read by the bench's read rule. The baseline of task 37 SHALL be `git grep -n -p -w <name>`, which prints the enclosing function line of each hit. The tokens of these tasks SHALL be summed in a new summary key only. The stored rows of the removed click tasks 35 and 38 stay in the results as history.

The references flow SHALL page by the range in the answer's header, not by a fixed page size.

#### Scenario: Body saves a turn
- **WHEN** task 33 runs
- **THEN** its `groot` flow has 1 request in 1 turn, and its `groot-before` and `baseline` flows each have 2 requests in 2 turns

#### Scenario: Default page
- **WHEN** a references task has 69 refs
- **THEN** its `groot` flow has 1 request, because the default page is 100

### Requirement: A/B tasks with automatic checks
The A/B test SHALL have 5 to 15 tasks on the pinned clones (hono and typescript-eslint), including a real JS/TS project, covering find, explain, refactor and fix. Each task SHALL have a fixed prompt, an optional setup step (for example a committed bug to fix), an automatic check, and a committed reference solution. A check SHALL be one of: an expected answer read from a final `ANSWER:` block of the agent's reply, a script over the files the agent left, or the repo's own tests and typecheck. A self-test SHALL run every check, with no model, on the start state (it MUST fail) and on the reference solution (it MUST pass). The click (Python) and mockito (Java) tasks were removed on 2026-12-05; their stored results stay as history.

#### Scenario: Self-test
- **WHEN** the self-test runs
- **THEN** every task's check fails on the start state and passes on its reference solution, or the self-test exits with an error naming the task

#### Scenario: Overloaded name in a rename
- **WHEN** an agent renames the `mergePath` of `src/utils/url.ts` in hono and also renames the unrelated `mergePath` of `src/client/utils.ts`
- **THEN** the check fails

### Requirement: Rerun campaign against stored baselines
The A/B harness SHALL have a `rerun` campaign: the `noisy` tasks plus `hono-rename` and `hono-callers`, 5 repeats, one default arm `plain+groot+instr`, a campaign cap of $3. Without `--arms` it SHALL plan 25 runs. Its report SHALL take the plain baselines from the stored results files instead of re-running them, and SHALL show the groot use rate per task (runs with at least one groot call, and the tools called) before turns, tool calls, tokens, cost and wall time.

#### Scenario: Plan
- **WHEN** the dry run of the `rerun` campaign runs with no `--arms`
- **THEN** it lists 25 runs, all in the arm `plain+groot+instr`, with an estimate within the cap

#### Scenario: Report order
- **WHEN** the `rerun` report is built
- **THEN** the use-rate table comes first, and the comparison table shows `plain` and `plain+groot+instr` rows for each task

## REMOVED Requirements

### Requirement: Java tasks
**Reason**: Java support is removed by the owner's decision on 2026-12-05: groot targets full-stack web on the JS/TS stack. The mockito tasks cannot run without a Java provider.
**Migration**: None. The stored rows stay in `bench/results/` as history; the code is in git history and the tag `v0.7.0`.

### Requirement: Noisy A/B tasks
**Reason**: It asked for a Java task on mockito, and its scenario "Wrong overload" was about that task. Java support is removed by the owner's decision on 2026-12-05.
**Migration**: See "Noisy A/B tasks (TS)".

## ADDED Requirements

### Requirement: Noisy A/B tasks (TS)
The A/B test SHALL have noisy tasks: tasks where a text search for the symbol's name returns many lines that are not uses of that symbol (a common method name in several classes, overloads, aliased imports or re-exports, or a same-named symbol in another package). The plain-arm pilot result of every noisy task SHALL be recorded with its pass count, cost and agent version. The prompt SHALL state the goal like a user would and SHALL NOT name a tool. The reference answer of a find task SHALL be checked against groot's references output and read by hand.

#### Scenario: Unrelated same-named function
- **WHEN** an agent renames the `getTypeName` of `packages/type-utils` and also changes the `getTypeName` of `packages/website`
- **THEN** the check fails
