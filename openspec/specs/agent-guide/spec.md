# agent-guide Specification

## Purpose
A short routing guide tells agents when and how to use groot tools. One source in the code feeds the MCP instructions, the groot_guide prompt, the groot://guide resource and the packaged SKILL.md, within a token budget.

## Requirements

### Requirement: Guide content
The guide SHALL say: when to use groot instead of grep or Read (medium and large repos, path aliases, barrel re-exports, overloaded names, multi-file renames) and that for tiny repos `rg` and `tsc` are fine; how to address a symbol (`file` + `line` + `symbol`); to call `outline` before a Read of a large file (`depth: 1` for the top level only); to call `lsp_definition` with `body: true` to read a function or class instead of Read; that `lsp_definition` takes `kind` `type` or `implementation`; to call `symbol_brief` to learn what a symbol is and who uses it instead of definition + hover + references, and that `body: true` adds the source; to call `lsp_workspace_symbol` to find a symbol by name when there is no file yet; that `lsp_references` groups refs by enclosing function; how to page (`limit`, `offset`); when snippets are on or off (auto by total count, `snippets: true` or `false` to force); to use `lsp_rename` instead of Read + Edit; to run `lsp_diagnostics` with explicit files after edits; and `groot_status` for troubleshooting.

#### Scenario: Topics present
- **WHEN** the guide is read
- **THEN** it names `outline`, `symbol_brief`, `lsp_workspace_symbol`, `body`, `kind`, `implementation`, `lsp_rename`, `lsp_diagnostics`, `groot_status`, `limit`, `offset`, `snippets` and enclosing function

### Requirement: Guide token budget
The guide SHALL be at most 250 tokens, counted with the o200k_base tokenizer as a proxy. Each later tool item SHALL add its line to the single guide source and stay within the budget.

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test counts the guide tokens and fails above 250

### Requirement: SKILL.md matches the guide
`skills/groot/SKILL.md` SHALL be generated from the guide source, and a test SHALL fail when the committed file differs.

#### Scenario: Stale skill file
- **WHEN** the guide changes and `SKILL.md` is not regenerated
- **THEN** the sync test fails
