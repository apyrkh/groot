## MODIFIED Requirements

### Requirement: Guide content
The guide SHALL say: when to use groot instead of grep or Read (medium and large repos, path aliases, barrel re-exports, overloaded names, multi-file renames) and that for tiny repos `rg` and `tsc` are fine; how to address a symbol (`file` + `line` + `symbol`, or `file` + `symbol` without `line` for a name declared in the file, `Class.method` for a member); to call `outline` before a Read of a large file (`depth: 1` for the top level only); to call `lsp_definition` with `body: true` to read a function or class instead of Read; that `lsp_definition` takes `kind` `type` or `implementation`; to call `symbol_brief` to learn what a symbol is and who uses it instead of definition + hover + references, and that `body: true` adds the source; to call `lsp_workspace_symbol` to find a symbol by name when there is no file yet; that `lsp_references` groups refs by enclosing function; how to page (`limit`, `offset`); when snippets are on or off (auto by total count, `snippets: true` or `false` to force); to use `lsp_rename` instead of Read + Edit; to run `lsp_diagnostics` with explicit files after edits; and `groot_status` for troubleshooting.

#### Scenario: Topics present
- **WHEN** the guide is read
- **THEN** it names `outline`, `symbol_brief`, `lsp_workspace_symbol`, `body`, `kind`, `implementation`, `lsp_rename`, `lsp_diagnostics`, `groot_status`, `limit`, `offset`, `snippets` and enclosing function, and says that `line` may be left out
