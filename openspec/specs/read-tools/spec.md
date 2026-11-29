# read-tools Specification

## Purpose
The three read-only code intelligence tools: where a symbol is defined, what it is, and where it is used. Output is compact plain text.

## Requirements

### Requirement: Common input and notes
`lsp_definition`, `lsp_hover` and `lsp_references` SHALL take `file`, `line`, `symbol`, `column` and `occurrence` as in the position-resolution spec. Resolution notes (`(resolved at line N)`, `(N more on line: cols ...)`) SHALL be printed on their own line after the answer. A resolution error SHALL be returned as `isError: true`. When the server was not ready at its cap, the answer SHALL end with the warming note and SHALL NOT be a silent empty answer.

#### Scenario: Drifted line
- **WHEN** the symbol is two lines away from the given line
- **THEN** the answer is correct and ends with `(resolved at line N)`

#### Scenario: Symbol not found
- **WHEN** the symbol is not within 3 lines
- **THEN** the result is an error with the line text and the tool does not query the server

#### Scenario: Warming
- **WHEN** readiness hits its cap
- **THEN** the answer ends with `(server warming up, Ns — retry)`

### Requirement: lsp_definition output
`lsp_definition` SHALL print `<symbol> → <path>:<line>:<col>` and, on the next line, the trimmed source line of the definition (at most 120 characters). Paths are relative to the workspace root; a path outside the root is printed absolute. Several definitions SHALL be listed, at most 5, followed by `+N more`. No result SHALL print `no definition found for <symbol> at <line>:<col>`.

#### Scenario: Single definition
- **WHEN** the symbol is imported from another file
- **THEN** the output is the arrow line and the signature line of the declaration

#### Scenario: Cross-package definition
- **WHEN** the symbol comes from another package of the monorepo
- **THEN** the path is relative to the monorepo root

#### Scenario: No definition
- **WHEN** the server returns no location
- **THEN** the output is the `no definition found` line

### Requirement: lsp_hover output
`lsp_hover` SHALL print the hover text as plain text: markdown code fences and blank lines removed. Text over 1,500 characters SHALL be cut, with a line that says how many characters were cut. An empty hover SHALL print `no hover info for <symbol> at <line>:<col>`.

#### Scenario: Signature and docs
- **WHEN** the symbol is a documented function
- **THEN** the first line is the signature without fences, followed by the docs

#### Scenario: Long hover
- **WHEN** the hover text is longer than 1,500 characters
- **THEN** the output is cut and ends with `(… N more chars cut)`

### Requirement: lsp_references output
`lsp_references` SHALL print `<symbol>: <N> refs in <M> files`, plus ` (showing a-b)` when the page is not the whole list, then references grouped by file (sorted by path, then position), each as `<line>:<col>` plus a trimmed source line of at most 100 characters (`snippets`, default true). `limit` (integer, default 30) and `offset` (integer, default 0) page the list. When refs remain, the last line SHALL be `+K more → offset=<next>`. `includeDeclaration` defaults to false. No result SHALL print `no references found for <symbol> at <line>:<col>`. An `offset` past the end SHALL say how many refs exist.

#### Scenario: Cross-package references
- **WHEN** the symbol is used in two other packages, including a spec project
- **THEN** all uses are listed and none is missing

#### Scenario: Truncation
- **WHEN** there are more refs than `limit`
- **THEN** the header shows the range, and the last line gives the count left and the next offset

#### Scenario: Paging
- **WHEN** the call repeats with the printed `offset`
- **THEN** the next refs are listed, with no overlap

#### Scenario: Whole list on one page
- **WHEN** all refs fit in `limit`
- **THEN** the header has no `(showing a-b)` part

### Requirement: Fresh results after outside edits
When a result range in a workspace source file that is not open no longer covers one whole identifier on disk, `lsp_definition` and `lsp_references` SHALL sync that file and query again in the same call.

#### Scenario: Target file edited by another tool
- **WHEN** a file groot never opened gets new lines at the top, and `lsp_definition` is called right after
- **THEN** the answer shows the new line of the definition

### Requirement: Dependents before references
`lsp_references` SHALL open one file per dependent project (see lifecycle) and wait for readiness before it queries. It SHALL repeat the query until two answers have the same count (at most 3 extra tries) when files were opened or the first answer was empty. When the first readiness wait hit its cap, or there is no identifier at the position, it SHALL skip this step and not wait again.

#### Scenario: Monorepo
- **WHEN** references are asked for a symbol of `core` on a cold server
- **THEN** the uses in `app-a`, `app-b` and the `app-b` test file are all returned
