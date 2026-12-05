# agent-guide Specification

## Purpose
One instructions block tells agents when and how to use the groot commands. One source in the code feeds its two forms: the shell form (`groot instructions`, the README) and the MCP form (`groot instructions --mcp`, the server's `instructions`), within a token budget.

## Requirements

### Requirement: One instructions source
groot SHALL have one instructions block, with one source in the code: a list of lines, one per usage form of a command, `` `groot <form>` - one-line description ``. The block SHALL have two forms that share every line of that list and differ only in the header and the intro line:
- the shell form, for an agent that has `groot` on PATH: the intro says what `groot` is and when to use it (TypeScript and JavaScript code, and, in one parenthesis, that `outline`, `at` and `grep` also read CSS, HTML and JSON files, when the agent knows a symbol name, subagents too, smaller and more exact than `rg` or `cat`);
- the MCP form, for an agent that has the groot MCP server: the intro says the same about the `groot` tool, that one of the lines goes into `command`, that it is not a shell (no pipes), and that `rename` and `mv` write files unless `--dry-run` is given.

The MCP form SHALL be the server's `instructions` (see mcp-server). There SHALL be no other guide text: no separate server guide, no prompt, no resource and no skill file.

#### Scenario: Same lines in both forms
- **WHEN** the tests run
- **THEN** a test fails when the list lines of the shell form and of the MCP form differ

#### Scenario: A line is a command that runs
- **WHEN** the tests run
- **THEN** a test takes the command and the flags of every list line and fails when the command table of the shell command does not know them

### Requirement: Block shape
After the header and the intro line, the block SHALL list every one of `def`, `impl`, `at`, `grep`, `refs`, `brief`, `hover`, `outline`, `symbols`, `check`, `rename` and `mv`. A command MAY have several lines when its forms differ in a useful way (`def` with `--no-body`, with several names and with `--type`; `refs` with and without a place; `rename` and `mv` with and without `--dry-run`; `outline` with `--depth 1`). Where it helps, a line says what it replaces (`cat`, `sed -n`, `rg -n`, `rg <name>`, `tsc`, `sed -i`, `git mv`). `instructions` SHALL NOT be in the block. After the commands, one line SHALL say that for several matches groot prints one ready command per match (exit code 2 in a shell) and that the agent runs the right one; `groot --help` SHALL be the last line. The block SHALL hold no paths, user names or repo facts.

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks, for both forms, the header, the intro line, one `` `groot …` - … `` line per form for every command, the several-matches line, and `groot --help` as the last line

### Requirement: Block budget
Each form of the block SHALL be at most 620 tokens, counted with the o200k_base tokenizer as a proxy.

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the tokens of both forms and fails above 620

### Requirement: Copies match the source
The package SHALL ship the shell form as `skills/groot/shell-instructions.md` and the MCP form as `skills/groot/mcp-instructions.md`, both generated from the source. The README SHALL hold the shell form verbatim. A test SHALL fail when a copy differs from the source.

#### Scenario: Stale copy
- **WHEN** the source changes and a shipped file or the README is not updated
- **THEN** the sync test fails
