# agent-guide Specification

## Purpose
One instructions block tells agents when and how to use the groot commands. One source in the code feeds the block (`groot instructions`, the README, CLAUDE.md), within a token budget.

## Requirements

### Requirement: One instructions source
groot SHALL have one instructions block, with one source in the code: a header, an intro line, and a list of lines, one per usage form of a command, `` `groot <form>` - one-line description ``. The block is for an agent that has `groot` on PATH: the intro says what `groot` is and when to use it (TypeScript and JavaScript code, and, in one parenthesis, that `outline`, `at` and `grep` also read CSS, HTML and JSON files, when the agent knows a symbol name, subagents too, smaller and more exact than `rg` or `cat`).

There SHALL be one form of the block and no other guide text: no MCP form, no server instructions, no prompt, no resource and no skill file.

#### Scenario: Same lines in both forms
- **WHEN** `groot instructions --mcp` runs
- **THEN** it is the error `groot: unknown flag "--mcp"; run groot --help` with exit code 1: there is one form, and `groot instructions` prints it

#### Scenario: A line is a command that runs
- **WHEN** the tests run
- **THEN** a test takes the command and the flags of every list line and fails when the command table of the shell command does not know them

### Requirement: Block shape
After the header and the intro line, the block SHALL list every one of `def`, `impl`, `at`, `grep`, `refs`, `brief`, `hover`, `outline`, `symbols`, `check`, `rename` and `mv`. A command MAY have several lines when its forms differ in a useful way (`def` with `--no-body`, with several names and with `--type`; `refs` with and without a place; `rename` and `mv` with and without `--dry-run`; `outline` with `--depth 1`). Where it helps, a line says what it replaces (`cat`, `sed -n`, `rg -n`, `rg <name>`, `tsc`, `sed -i`, `git mv`). `instructions` SHALL NOT be in the block. After the commands, one line SHALL say that for several matches groot prints one ready command per match (exit code 2 in a shell) and that the agent runs the right one; `groot --help` SHALL be the last line. The block SHALL hold no paths, user names or repo facts.

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks the header, the intro line, one `` `groot …` - … `` line per form for every command, the several-matches line, and `groot --help` as the last line

### Requirement: Block budget
The block SHALL be at most 620 tokens, counted with the o200k_base tokenizer as a proxy.

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the tokens of the block and fails above 620

### Requirement: Copies match the source
The package SHALL ship the block as `skills/groot/shell-instructions.md`, generated from the source. The README and the repo's `CLAUDE.md` SHALL hold the block verbatim. A test SHALL fail when a copy differs from the source.

#### Scenario: Stale copy
- **WHEN** the source changes and the shipped file, the README or `CLAUDE.md` is not updated
- **THEN** the sync test fails
