## ADDED Requirements

### Requirement: Agent A/B arms
The benchmark SHALL include an agent A/B test that runs a real coding agent (Claude Code, headless) on fixed tasks in four arms:
- `plain`: the agent's default tools, no extra guidance, and no `rg` or `fd` on the agent's shell path;
- `plain+groot`: as `plain`, plus groot as the only MCP server;
- `rich`: the default tools, `rg` and `fd` on the path, and a short generic guidance text from the repo appended to the system prompt;
- `rich+groot`: as `rich`, plus groot as the only MCP server.

The guidance text SHALL be committed in the repo, SHALL only describe how to search and read with `rg`, `fd` and line ranges, and SHALL NOT name groot. All arms of one campaign SHALL use the same agent version, model and effort level, and these SHALL be recorded in the results.

#### Scenario: Four arms per task
- **WHEN** a campaign runs a task with 1 repeat
- **THEN** it makes exactly one run in each of the four arms, and each run records its arm, model and agent version

#### Scenario: Plain has no rg
- **WHEN** an agent in a `plain` arm runs `rg` in its shell
- **THEN** the command is not found, the same as on a machine without ripgrep

### Requirement: Run isolation
Each run SHALL start in a fresh copy of the task's pinned repo, outside the user's home and outside the groot repo, so no parent folder adds instructions. Each run SHALL load no user-level settings, instructions (CLAUDE.md), auto memory, hooks, plugins, skills or slash commands, and SHALL load only the MCP servers of its arm (none, or groot). Isolation SHALL use the agent's CLI flags and environment only, and SHALL NOT change the user's login, credentials or config files. Every run SHALL check the session's start event (MCP servers and tool names) against its arm, and SHALL stop and be marked `invalid` when they differ; an invalid run SHALL NOT count in any result. The harness SHALL have a zero-cost isolation probe that sends a session to a local fake API (no network to any model) and asserts that the first request holds no user instructions, the arm's tools only, the guidance text only in `rich` arms, and groot's instructions only in groot arms.

#### Scenario: Stray MCP server
- **WHEN** a session in a `plain` arm starts with any MCP server connected
- **THEN** the harness stops that run, marks it `invalid`, and leaves it out of every result

#### Scenario: Probe before spending
- **WHEN** the isolation probe runs
- **THEN** no model is called, and it fails if the first request of any arm holds a user instruction file, a skill list or another arm's tools

### Requirement: A/B tasks with automatic checks
The A/B test SHALL have 5 to 10 tasks on the pinned clones, including a real JS/TS project, covering find, explain, refactor and fix. Each task SHALL have a fixed prompt, an optional setup step (for example a committed bug to fix), an automatic check, and a committed reference solution. A check SHALL be one of: an expected answer read from a final `ANSWER:` block of the agent's reply, a script over the files the agent left, or the repo's own tests and typecheck. A self-test SHALL run every check, with no model, on the start state (it MUST fail) and on the reference solution (it MUST pass).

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
The A/B report SHALL compare `plain+groot` only with `plain`, and `rich+groot` only with `rich`; it SHALL NOT pool or average across the two baselines. Per task and arm it SHALL give the pass count out of the repeats, and the median and the min-max spread of cost, turns, tool calls, tokens and wall time. Committed results SHALL hold no local paths, user names or other private data, and SHALL name the agent version, model, effort, repo commits and run date.

#### Scenario: Two tables
- **WHEN** the report is written
- **THEN** it has one comparison for the plain baseline and one for the rich baseline, and no number that mixes them

#### Scenario: No private data
- **WHEN** the committed results JSON is searched for the user's home path or git user name
- **THEN** nothing is found
