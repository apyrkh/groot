## MODIFIED Requirements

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
