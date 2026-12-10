## MODIFIED Requirements

### Requirement: One instructions source
groot SHALL have one instructions block, with one source in the code: a header, an intro line, a list of swap lines, a list of command lines and a list of fact lines. The block is for an agent that has `groot` on PATH: the intro says what `groot` is (TypeScript and JavaScript code, and, in one parenthesis, that `outline`, `at` and `grep` also read CSS, HTML and JSON files) and that the agent uses it in place of `cat`, `sed -n` and `rg` on code, in subagents too.

There SHALL be one form of the block and no other guide text: no MCP form, no server instructions, no prompt, no resource and no skill file.

#### Scenario: Same lines in both forms
- **WHEN** `groot instructions --mcp` runs
- **THEN** it is the error `groot: unknown flag "--mcp"; run groot --help` with exit code 1: there is one form, and `groot instructions` prints it

#### Scenario: A line is a command that runs
- **WHEN** the tests run
- **THEN** a test takes the command and the flags of every command line and of the groot side of every swap line, and fails when the command table of the shell command does not know them

### Requirement: Block shape
After the header and the intro line, the block SHALL have, in this order:
- Swap lines, each `` `<shell habit>` → `<groot command>` `` with at most a short note: a hand-made definition (`rg -n X -A20 a.ts`, or `cat` for one function) → `groot def X`; a `sed -n` window after a hit or a stack trace → `groot at <file>:<line>`; `rg "^export" <folder>` → `groot outline <folder> --exports`; listing the tests of a file → `groot outline <test file>`, then `groot at`; `rg X <folder>` with a test-exclusion glob → `groot grep X <folder>`, noting that tests are left out unless `--tests`.
- A line `Commands:`, then at least one `` `groot <form>` - <description> `` line for every one of `def`, `impl`, `at`, `grep`, `refs`, `brief`, `hover`, `outline`, `symbols`, `check`, `rename` and `mv`. A command MAY fold its useful forms into one line (`def` with several names, `--no-body` and `--type`; `rename` and `mv` with `[--dry-run]`; `outline` with a folder and `--exports`).
- Fact lines: the output is already capped and a cut says how to read the rest, so no `| head`; for several matches groot prints one ready command per match (exit code 2) and the agent runs the right one; several groot commands fit in one shell line with `;`.
- `groot --help` as the last line.

`instructions` SHALL NOT be in the block. The block SHALL hold no paths, user names, project names, measured counts or repo facts.

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks the header, the intro line, the five swap lines, the `Commands:` line, a command line for every command, the three fact lines, and `groot --help` as the last line

#### Scenario: Every command kept
- **WHEN** the tests run
- **THEN** `brief`, `hover` and `impl` each have a command line in the block
