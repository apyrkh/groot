## MODIFIED Requirements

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

### Requirement: Block budget
Each form of the block SHALL be at most 620 tokens, counted with the o200k_base tokenizer as a proxy.

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the tokens of both forms and fails above 620
