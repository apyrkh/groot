# agent-guide Specification

## Purpose
A short routing guide tells agents when and how to use groot tools. One source in the code feeds the MCP instructions, the groot_guide prompt, the groot://guide resource and the packaged SKILL.md, within a token budget.

## Requirements

### Requirement: Guide content
The guide SHALL say: when to use groot instead of grep or Read (medium and large repos, path aliases, barrel re-exports, overloaded names, multi-file renames), and it SHALL NOT say that `rg` or `tsc` are fine on tiny repos; how to address a symbol (`file` + `line` + `symbol`); to call `outline` before a Read of a large file (`depth: 1` for the top level only); to call `lsp_definition` with `body: true` to read a function or class instead of Read; that `lsp_definition` takes `kind` `type` or `implementation`; to call `symbol_brief` to learn what a symbol is and who uses it instead of definition + hover + references, and that `body: true` adds the source; to call `lsp_workspace_symbol` to find a symbol by name when there is no file yet; to call `lsp_references` to find who calls a symbol or where it is used, because one call gives every use with its enclosing function while grep needs extra reads for the names and can drop lines; to use `lsp_rename` instead of Read + Edit; to use `lsp_move_file` to move or rename a file instead of `mv` and hand edits of the imports; to call `lsp_fix_imports` with the changed files after moving or deleting code; to run `lsp_diagnostics` with explicit files after edits; and `groot_status` for troubleshooting. Paging and snippet arguments (`limit`, `offset`, `snippets`) SHALL be described in the tool schema, not in the guide.

#### Scenario: Topics present
- **WHEN** the guide is read
- **THEN** it names `outline`, `symbol_brief`, `lsp_workspace_symbol`, `lsp_references`, `body`, `kind`, `implementation`, `lsp_rename`, `lsp_move_file`, `lsp_fix_imports`, `lsp_diagnostics`, `groot_status` and enclosing function

#### Scenario: Callers trigger
- **WHEN** the guide is read
- **THEN** it contains "who calls" and "where X is used" next to `lsp_references`

#### Scenario: No tiny-repo permission
- **WHEN** the guide is read
- **THEN** it does not contain "tiny repos" and does not tell the agent that `rg` or `tsc` are fine

### Requirement: Guide token budget
The guide SHALL be at most 270 tokens, counted with the o200k_base tokenizer as a proxy. Each later tool item SHALL add its line to the single guide source and stay within the budget.

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test counts the guide tokens and fails above 270

### Requirement: SKILL.md matches the guide
`skills/groot/SKILL.md` SHALL be generated from the guide source, and a test SHALL fail when the committed file differs.

#### Scenario: Stale skill file
- **WHEN** the guide changes and `SKILL.md` is not regenerated
- **THEN** the sync test fails

### Requirement: Agent instructions block
groot SHALL ship a short instructions block for a user's own agent instruction file (`CLAUDE.md`, `AGENTS.md` or the like). The block SHALL be a header, one line that says when the rules apply, and one rule per line; each rule starts with the backticked tool name, then the case in the agent's words, and the callers, rename and file move rules SHALL say what the tool gives. Rules SHALL NOT name the replaced habit as a negation (such as "not `sed`"); the contrast with text search is stated once, in the line before the rules. It SHALL cover at least: `lsp_references` for who calls X or where X is used; `lsp_rename` for renaming a symbol; `lsp_move_file` for moving or renaming a file; `lsp_fix_imports` for fixing imports after moving code; `lsp_definition` with `body: true` for reading one function or class; `outline` for what a large file holds; `lsp_diagnostics` after edits, with the changed files. It SHALL say that the rules apply when the groot tools are present. It SHALL use plain tool names with no client-specific prefix, and SHALL hold no paths, user names or repo-specific facts. It SHALL be at most 150 tokens, counted with the o200k_base tokenizer as a proxy. It SHALL NOT change the server `instructions` text.

#### Scenario: Rules present
- **WHEN** the block is read
- **THEN** each rule starts with its tool name: `lsp_references` with "who calls", `lsp_rename` with "rename", `lsp_move_file` with "move", `lsp_fix_imports` with "imports", `lsp_definition` with `body: true`, `outline` and `lsp_diagnostics`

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
