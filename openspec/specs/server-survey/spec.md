# server-survey Specification

## Purpose
The S5 script shows how many groot processes and language servers run on one machine during normal agent work, per root, with their memory. Its data feeds the C2 daemon decision.

## Requirements

### Requirement: Survey script
The repo SHALL have a script `bench/procs.ts`, run with `bun bench/procs.ts`, outside the published package. It SHALL read the process table once, find every running groot process, and print for each one: its pid, its client (the nearest ancestor that is not an `npm`, `npx`, `bunx` or shell wrapper, as pid and command name), its working directory, the RSS of its whole process tree, and each language server child with its working directory (the server root) and the RSS of its tree. A wrapper process that only starts groot SHALL NOT count as a groot process.

#### Scenario: Two sessions
- **WHEN** two agent sessions each run groot, and each groot has one TS server
- **THEN** the script lists two groot processes, each with its client, cwd, RSS and one server line

#### Scenario: Started through npx
- **WHEN** groot was started with `npx -y groot-mcp`
- **THEN** only the process that runs groot is listed, not the `npm exec` or shell wrappers above it

### Requirement: Duplicates are flagged
The script SHALL group language servers by root and print one line per root with the number of servers and their total RSS. A root with 2 or more servers SHALL be marked as a duplicate. It SHALL also mark a client that has 2 or more groot processes, so the user can see whether subagents reuse the parent's groot process. It SHALL end with totals: groot processes, servers, roots with duplicates, and total RSS.

#### Scenario: Same root twice
- **WHEN** two groot processes each run a TS server on `~/repo`
- **THEN** the `~/repo` line says 2 servers and is marked as a duplicate

#### Scenario: Subagent check
- **WHEN** a Claude Code session with a running subagent has one groot process
- **THEN** its client shows 1 groot process and is not marked

### Requirement: Samples over time
With `--json`, the script SHALL print one JSON line with a timestamp and the same data, so the user can append samples to a file. The script SHALL NOT write any file itself, and groot SHALL NOT share any state between sessions for it.

#### Scenario: Collect a sample
- **WHEN** the user runs `bun bench/procs.ts --json >> ~/groot-procs.jsonl`
- **THEN** one line with a timestamp, the groot processes, their servers and the per-root groups is appended

### Requirement: Documented and recorded
`docs/BENCHMARKS.md` SHALL say in one or two lines how to run the script during normal work. After the user's week of normal use, the S5 results (most groot processes at one time, how many share a root, total RSS, whether subagents reuse the parent's process) SHALL be written into `docs/project-context.md` C3.

#### Scenario: How to run
- **WHEN** a user reads `docs/BENCHMARKS.md`
- **THEN** it has the command to run the survey and the `--json` form to collect samples
