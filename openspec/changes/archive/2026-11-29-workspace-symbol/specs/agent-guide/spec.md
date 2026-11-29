## MODIFIED Requirements

### Requirement: Guide content
The guide SHALL say: when to use groot instead of grep or Read (medium and large repos, path aliases, barrel re-exports, overloaded names, multi-file renames) and that for tiny repos `rg` and `tsc` are fine; how to address a symbol (`file` + `line` + `symbol`); to call `outline` before a Read of a large file (`depth: 1` for the top level only); to call `symbol_brief` to learn what a symbol is and who uses it instead of definition + hover + references; to call `lsp_workspace_symbol` to find a symbol by name when there is no file yet; that `lsp_definition` takes `kind` `type` or `implementation`; how to page (`limit`, `offset`); when snippets are on or off (auto by total count, `snippets: false` for locations only); to use `lsp_rename` instead of Read + Edit; to run `lsp_diagnostics` with explicit files after edits; and `groot_status` for troubleshooting.

#### Scenario: Topics present
- **WHEN** the guide is read
- **THEN** it names `outline`, `symbol_brief`, `lsp_workspace_symbol`, `kind`, `implementation`, `lsp_rename`, `lsp_diagnostics`, `groot_status`, `limit`, `offset` and `snippets`
