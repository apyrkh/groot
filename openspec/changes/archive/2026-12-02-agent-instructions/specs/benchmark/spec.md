## MODIFIED Requirements

### Requirement: Agent A/B arms
The benchmark SHALL include an agent A/B test that runs a real coding agent (Claude Code, headless) on fixed tasks in these arms:
- `plain`: the agent's default tools, no extra guidance, and no `rg` or `fd` on the agent's shell path;
- `plain+groot`: as `plain`, plus groot as the only MCP server;
- `rich`: the default tools, `rg` and `fd` on the path, and a short generic guidance text from the repo appended to the system prompt;
- `rich+groot`: as `rich`, plus groot as the only MCP server;
- `plain+groot+instr`: as `plain+groot`, plus groot's agent instructions block as the project `CLAUDE.md` of the repo copy;
- `rich+groot+instr`: as `rich+groot`, plus the same `CLAUDE.md`.

The guidance text SHALL be committed in the repo, SHALL only describe how to search and read with `rg`, `fd` and line ranges, and SHALL NOT name groot. The instructions arms SHALL use the generated instructions block file unchanged. A campaign SHALL run the four original arms unless arms are named. All arms of one campaign SHALL use the same agent version, model and effort level, and these SHALL be recorded in the results.

#### Scenario: Four arms per task
- **WHEN** a campaign runs a task with 1 repeat and names no arms
- **THEN** it makes exactly one run in each of the four original arms, and each run records its arm, model and agent version

#### Scenario: Plain has no rg
- **WHEN** an agent in a `plain` arm runs `rg` in its shell
- **THEN** the command is not found, the same as on a machine without ripgrep

#### Scenario: Instructions arm
- **WHEN** a run in `plain+groot+instr` starts
- **THEN** the repo copy holds a committed `CLAUDE.md` equal to the instructions block file, and the agent's diff after the run does not include it

### Requirement: Run isolation
Each run SHALL start in a fresh copy of the task's pinned repo, outside the user's home and outside the groot repo, so no parent folder adds instructions. Each run SHALL load no user-level settings, instructions (CLAUDE.md), auto memory, hooks, plugins, skills or slash commands, and SHALL load only the MCP servers of its arm (none, or groot). The only project instruction file SHALL be the instructions block in the `+instr` arms. Isolation SHALL use the agent's CLI flags and environment only, and SHALL NOT change the user's login, credentials or config files. Every run SHALL check the session's start event (MCP servers and tool names) against its arm, and SHALL stop and be marked `invalid` when they differ; an invalid run SHALL NOT count in any result. The harness SHALL have a zero-cost isolation probe that sends a session to a local fake API (no network to any model) and asserts that the first request holds no user instructions, the arm's tools only, the guidance text only in `rich` arms, groot's instructions only in groot arms, and the instructions block only in `+instr` arms.

#### Scenario: Stray MCP server
- **WHEN** a session in a `plain` arm starts with any MCP server connected
- **THEN** the harness stops that run, marks it `invalid`, and leaves it out of every result

#### Scenario: Probe before spending
- **WHEN** the isolation probe runs
- **THEN** no model is called, and it fails if the first request of any arm holds a user instruction file, a skill list or another arm's tools

#### Scenario: Block reaches the model
- **WHEN** the isolation probe runs the `+instr` arms
- **THEN** it fails unless their first request holds the instructions block, and it fails if any other arm's request holds it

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
