## ADDED Requirements

### Requirement: Agent instructions block
groot SHALL ship a short instructions block for a user's own agent instruction file (`CLAUDE.md`, `AGENTS.md` or the like). The block SHALL be a header, one line that says when the rules apply, and one rule per line; each rule starts with the backticked tool name, then the case in the agent's words, and the callers and rename rules SHALL say what the tool gives. Rules SHALL NOT name the replaced habit as a negation (such as "not `sed`"); the contrast with text search is stated once, in the line before the rules. It SHALL cover at least: `lsp_references` for who calls X or where X is used; `lsp_rename` for renaming a symbol; `lsp_definition` with `body: true` for reading one function or class; `outline` for what a large file holds; `lsp_diagnostics` after edits, with the changed files. It SHALL say that the rules apply when the groot tools are present. It SHALL use plain tool names with no client-specific prefix, and SHALL hold no paths, user names or repo-specific facts. It SHALL be at most 150 tokens, counted with the o200k_base tokenizer as a proxy. It SHALL NOT change the server `instructions` text.

#### Scenario: Rules present
- **WHEN** the block is read
- **THEN** each rule starts with its tool name: `lsp_references` with "who calls", `lsp_rename` with "rename", `lsp_definition` with `body: true`, `outline` and `lsp_diagnostics`

#### Scenario: No negations
- **WHEN** the block is read
- **THEN** no rule line contains "not `" or ", not "

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test counts the block tokens and fails above 150

#### Scenario: Only real tools
- **WHEN** the block names a tool
- **THEN** that tool is in groot's tool list and is also named in the guide, or a test fails

### Requirement: Instructions block copies match the source
The block SHALL have one source in the code. The file `skills/groot/agent-instructions.md` SHALL be generated from it and shipped in the npm package. The README section "Teach your agent" SHALL contain the block verbatim. A test SHALL fail when either copy differs from the source.

#### Scenario: Stale copy
- **WHEN** the block source changes and the file or the README is not updated
- **THEN** the sync test fails
