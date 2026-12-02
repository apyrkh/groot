## ADDED Requirements

### Requirement: Agent instructions block
groot SHALL ship a short instructions block for a user's own agent instruction file (`CLAUDE.md`, `AGENTS.md` or the like). The block SHALL be a header, one line that says when the rules apply, and one rule per line; each rule starts with the task in the agent's words, names the groot tool and the shell or Read habit it replaces, and the callers and rename rules SHALL give a short reason. It SHALL cover at least: who calls X or where X is used → `lsp_references` (not `rg` or grep); renaming a symbol → `lsp_rename` (not `sed`); reading one function or class → `lsp_definition` with `body: true` (not Read); what a large file holds → `outline` (not Read); after edits → `lsp_diagnostics` with the changed files. It SHALL say that the rules apply when the groot tools are present. It SHALL use plain tool names with no client-specific prefix, and SHALL hold no paths, user names or repo-specific facts. It SHALL be at most 150 tokens, counted with the o200k_base tokenizer as a proxy. It SHALL NOT change the server `instructions` text.

#### Scenario: Rules present
- **WHEN** the block is read
- **THEN** it names `lsp_references` with "who calls", `lsp_rename` with `sed`, `lsp_definition` with `body: true`, `outline` and `lsp_diagnostics`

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
