## MODIFIED Requirements

### Requirement: Guide content
The guide SHALL say: when to use groot instead of grep or Read (medium and large repos, path aliases, barrel re-exports, overloaded names, multi-file renames), and it SHALL NOT say that `rg` or `tsc` are fine on tiny repos; how to address a symbol (`file` + `line` + `symbol`); to call `outline` before a Read of a large file (`depth: 1` for the top level only); to call `lsp_definition` with `body: true` to read a function or class instead of Read; that `lsp_definition` takes `kind` `type` or `implementation`; to call `symbol_brief` to learn what a symbol is and who uses it instead of definition + hover + references, and that `body: true` adds the source; to call `lsp_workspace_symbol` to find a symbol by name when there is no file yet; to call `lsp_references` to find who calls a symbol or where it is used, because one call gives every use with its enclosing function while grep needs extra reads for the names and can drop lines; to use `lsp_rename` instead of Read + Edit; to run `lsp_diagnostics` with explicit files after edits; and `groot_status` for troubleshooting. Paging and snippet arguments (`limit`, `offset`, `snippets`) SHALL be described in the tool schema, not in the guide.

#### Scenario: Topics present
- **WHEN** the guide is read
- **THEN** it names `outline`, `symbol_brief`, `lsp_workspace_symbol`, `lsp_references`, `body`, `kind`, `implementation`, `lsp_rename`, `lsp_diagnostics`, `groot_status` and enclosing function

#### Scenario: Callers trigger
- **WHEN** the guide is read
- **THEN** it contains "who calls" and "where X is used" next to `lsp_references`

#### Scenario: No tiny-repo permission
- **WHEN** the guide is read
- **THEN** it does not contain "tiny repos" and does not tell the agent that `rg` or `tsc` are fine
