## MODIFIED Requirements

### Requirement: A/B tasks with automatic checks
The A/B test SHALL have 5 to 15 tasks on the pinned clones (hono, typescript-eslint, click and mockito), including a real JS/TS project, covering find, explain, refactor and fix. Each task SHALL have a fixed prompt, an optional setup step (for example a committed bug to fix), an automatic check, and a committed reference solution. A check SHALL be one of: an expected answer read from a final `ANSWER:` block of the agent's reply, a script over the files the agent left, or the repo's own tests and typecheck. A self-test SHALL run every check, with no model, on the start state (it MUST fail) and on the reference solution (it MUST pass).

#### Scenario: Self-test
- **WHEN** the self-test runs
- **THEN** every task's check fails on the start state and passes on its reference solution, or the self-test exits with an error naming the task

#### Scenario: Overloaded name in a rename
- **WHEN** an agent renames the `mergePath` of `src/utils/url.ts` in hono and also renames the unrelated `mergePath` of `src/client/utils.ts`
- **THEN** the check fails

## ADDED Requirements

### Requirement: Noisy A/B tasks
The A/B test SHALL have 3 or 4 noisy tasks: tasks where a text search for the symbol's name returns many lines that are not uses of that symbol (a common method name in several classes, overloads, aliased imports or re-exports, or a same-named symbol in another package). At least one noisy task SHALL be in Java on mockito, unless no Java candidate passes the pilot rule; then the report SHALL say so. A candidate SHALL count as a noisy task only after a pilot of 5 runs in the `plain` arm where at most 3 runs pass. The pilot result of every candidate (kept or dropped) SHALL be recorded with its pass count, cost and agent version. The prompt SHALL state the goal like a user would and SHALL NOT name a tool. The reference answer of a find task SHALL be checked against groot's `lsp_references` output and read by hand.

#### Scenario: Candidate too easy
- **WHEN** a candidate passes 4 or 5 of 5 pilot runs in `plain`
- **THEN** it is dropped, and the benchmark report lists it with its pass count

#### Scenario: Wrong overload
- **WHEN** an agent's answer to the mockito task names a test class that calls only other `mock` overloads
- **THEN** the check fails

#### Scenario: Unrelated same-named function
- **WHEN** an agent renames the `getTypeName` of `packages/type-utils` and also changes the `getTypeName` of `packages/website`
- **THEN** the check fails
