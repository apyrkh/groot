## MODIFIED Requirements

### Requirement: lsp_definition output
`lsp_definition` SHALL print `<symbol> → <path>:<line>:<col>` and, on the next line, the trimmed source line of the definition (at most 120 characters). Paths are relative to the workspace root; a path outside the root is printed absolute. Several definitions SHALL be listed, at most 5 per page, followed by `+N more → offset=<next>`. No result SHALL print `no definition found for <symbol> at <line>:<col>`.

#### Scenario: Single definition
- **WHEN** the symbol is imported from another file
- **THEN** the output is the arrow line and the signature line of the declaration

#### Scenario: Cross-package definition
- **WHEN** the symbol comes from another package of the monorepo
- **THEN** the path is relative to the monorepo root

#### Scenario: No definition
- **WHEN** the server returns no location
- **THEN** the output is the `no definition found` line

## ADDED Requirements

### Requirement: lsp_definition kind
`lsp_definition` SHALL take an optional `kind`: `definition` (default), `type` or `implementation`. `definition` SHALL ask `textDocument/definition` and keep the output of the earlier requirement. `type` SHALL ask `textDocument/typeDefinition` and print the targets in the same form. `implementation` SHALL open the dependent projects of the symbol first (as `lsp_references` does), ask `textDocument/implementation` (again, up to 3 times, while the count changes; when the engine says it finds other projects' implementations only from a use site, also from the first use in up to 8 other files, picked in path order), merge the answers, remove duplicates, sort by path and position, and print the header `<symbol>: N implementations` (`1 implementation`, plus ` (showing a-b)` when the page is not the whole list) followed by the same two-line targets. An optional integer `offset` (default 0) SHALL skip targets; a page is 5 targets for `definition` and `type` and 20 for `implementation`. When targets remain, the last line SHALL be `+K more → offset=<next>`. No result SHALL print `no type definition found for <symbol> at <line>:<col>` or `no implementations found for <symbol> at <line>:<col>`. When the server has no capability for the kind, the call SHALL fail with a one-line error: `this language server has no type definition support; use lsp_hover` or `this language server has no implementation support; use lsp_references`.

#### Scenario: Type of a value
- **WHEN** `kind` is `type` on a variable declared with an interface type
- **THEN** the output points at the interface declaration

#### Scenario: Implementations in two packages
- **WHEN** `kind` is `implementation` on an interface in one package that classes in two other packages implement, and those packages have no open file
- **THEN** the output lists the classes of both packages

#### Scenario: Default kind unchanged
- **WHEN** `kind` is not given
- **THEN** the output is that of `definition`

#### Scenario: Paging
- **WHEN** there are more targets than a page
- **THEN** the last line is `+K more → offset=<next>` and a call with that `offset` lists the next targets

#### Scenario: No capability
- **WHEN** the server does not announce `typeDefinitionProvider` and `kind` is `type`
- **THEN** the result is the one-line error and the server is not asked
