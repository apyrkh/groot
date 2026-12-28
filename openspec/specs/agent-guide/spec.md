# agent-guide Specification

## Purpose
One instructions block tells agents when and how to use the groot commands. One source in the code feeds the block (`groot instructions`, the README, CLAUDE.md), within a token budget.

## Requirements

### Requirement: One instructions source
groot SHALL have one instructions block, with one source in the code: a header, an intro line, a list of swap lines, an idea line, a rule line, a list of command lines and a list of fact lines. The block is for an agent that has `groot` on PATH: the intro says what `groot` is (TypeScript and JavaScript code, and, in one parenthesis, that `outline`, `at` and `grep` also read CSS, HTML and JSON files), that it finds the place in code with exact line ranges, and that it is for subagents too.

There SHALL be one form of the block and no other guide text: no MCP form, no server instructions, no prompt, no resource and no skill file.

#### Scenario: No MCP form
- **WHEN** `groot instructions --mcp` runs
- **THEN** it is the error `groot: unknown flag "--mcp"; run groot --help` with exit code 1: there is one form, and `groot instructions` prints it

#### Scenario: A line is a command that runs
- **WHEN** the tests run
- **THEN** a test takes the command and the flags of every command line, of the groot side of every swap line and of the rule line, and fails when the command table of the shell command does not know them

### Requirement: Block shape
After the header and the intro line, the block SHALL have, in this order:
- Swap lines, each `` `<shell habit>` → `<groot command>` `` with at most a short note, one for each guess that groot removes: a whole-file `cat` to find one function → `groot outline <file>`, then read the lines it names; a hand-made definition (`` `rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) ``) → `groot def X`; `rg "^export" <file>` → `groot outline <file> --exports`; listing the tests of a file → `groot outline <test file>`; `rg X <folder>` for the uses of a symbol → `groot refs X`. There SHALL be no swap of a `sed -n` range read alone: reading exact lines is the wanted way; only the search-then-read pair for one symbol is swapped.
- One idea line, in plain words: every answer has line ranges; read exactly those lines (for example with `sed -n`), not the whole file.
- One rule line: before a change or a deletion of a function, run `groot refs <name>` and `groot refs <name> --tests`, to know who uses it and which tests.
- A line `Commands:`, then at least one `` `groot <form>` - <description> `` line for every one of `def`, `impl`, `at`, `grep`, `refs`, `brief`, `hover`, `outline`, `symbols`, `check`, `rename` and `mv`. A command MAY fold its useful forms into one line (`def` with several names, `--no-body` and `--type`; `rename` and `mv` with `[--dry-run]`; `outline` with several files and `--exports`). The `outline` command line SHALL say that its entries have line ranges.
- Fact lines: the output is already capped and a cut says how to read the rest, so no `| head`; tests are left out of `grep` unless `--tests`; for several matches groot prints one ready command per match (exit code 2) and the agent runs the right one; several groot commands fit in one shell line with `;`.
- `groot --help` as the last line.

`instructions` SHALL NOT be in the block. The block SHALL hold no paths, user names, project names, measured counts or repo facts.

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks the header, the intro line, the five swap lines, the idea line, the rule line, the `Commands:` line, a command line for every command, the four fact lines, and `groot --help` as the last line

#### Scenario: No range read is replaced
- **WHEN** the tests run
- **THEN** no swap line has a `sed -n` read alone on its shell side: the only swap line that names `sed -n` starts with an `rg -n` search

#### Scenario: Every command kept
- **WHEN** the tests run
- **THEN** `brief`, `hover` and `impl` each have a command line in the block

#### Scenario: The two-step habit
- **WHEN** `groot instructions` runs
- **THEN** one swap line names `rg -n X a.ts` followed by a `sed -n` read and gives `groot def X`

### Requirement: Block budget
The block SHALL be at most 660 tokens, counted with the o200k_base tokenizer as a proxy.

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the tokens of the block and fails above 660

### Requirement: Copies match the source
The package SHALL ship the block as `skills/groot/shell-instructions.md`, generated from the source. The README and the repo's `CLAUDE.md` SHALL hold the block verbatim. A test SHALL fail when a copy differs from the source.

#### Scenario: Stale copy
- **WHEN** the source changes and the shipped file, the README or `CLAUDE.md` is not updated
- **THEN** the sync test fails
