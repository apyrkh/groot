## MODIFIED Requirements

### Requirement: lsp_references output
`lsp_references` SHALL print `<symbol>: <N> refs in <M> files`, plus ` (showing a-b)` when the page is not the whole list, then the references of the page grouped by file (sorted by path, then position). `limit` (integer, default 30) and `offset` (integer, default 0) page the list. `includeDeclaration` defaults to false. No result SHALL print `no references found for <symbol> at <line>:<col>`. An `offset` past the end SHALL say how many refs exist.

`snippets` is a boolean with no default value. When it is not given, it is auto: snippets are on when the total reference count is 10 or fewer, and off when it is more. The total is used, not the page size, so every page of a long result has the same form. The JSON schema SHALL show no `default` for `snippets`, and its description SHALL say that it is auto.

- **Snippets on:** each file path is on its own line, followed by one line per reference: `<line>:<col>` plus the trimmed source line, at most 100 characters.
- **Snippets off** (auto or `false`): one line per file: the path, two spaces, then the positions separated by one space, for example `src/cli.ts  12:9 48:3`.

When refs remain, a line SHALL say `+K more → offset=<next>`. When auto turned snippets off, the hint `snippets=true for source lines` SHALL be printed: joined to the paging line as `+K more → offset=<next> · snippets=true for source lines`, or on its own line when no refs remain. An explicit `snippets: false` SHALL NOT print this hint.

#### Scenario: Cross-package references
- **WHEN** the symbol is used in two other packages, including a spec project
- **THEN** all uses are listed and none is missing

#### Scenario: Truncation
- **WHEN** there are more refs than `limit`
- **THEN** the header shows the range, and the paging line gives the count left and the next offset

#### Scenario: Paging
- **WHEN** the call repeats with the printed `offset`
- **THEN** the next refs are listed, with no overlap

#### Scenario: Whole list on one page
- **WHEN** all refs fit in `limit`
- **THEN** the header has no `(showing a-b)` part

#### Scenario: Auto snippets on a short page
- **WHEN** `snippets` is not given and the total is 10 refs or fewer
- **THEN** every reference has its source line, and there is no snippets hint

#### Scenario: Auto snippets off on a long page
- **WHEN** `snippets` is not given, the list has 23 refs and `limit` is 20
- **THEN** each file is one line with its positions, and the last line is `+3 more → offset=20 · snippets=true for source lines`

#### Scenario: Auto off on a short last page
- **WHEN** `snippets` is not given, the total is 23 and the page is the last one (3 refs, `offset=20`)
- **THEN** the output uses the compact form and its last line is `snippets=true for source lines`

#### Scenario: Auto off with the whole list on one page
- **WHEN** `snippets` is not given and the whole list has 15 refs on one page
- **THEN** the output uses the compact form and its last line is `snippets=true for source lines`

#### Scenario: Snippets false
- **WHEN** `snippets` is `false` on a page of any size
- **THEN** the output uses the compact form with no snippets hint

#### Scenario: Snippets true
- **WHEN** `snippets` is `true` on a page of 30 refs
- **THEN** every reference has its source line

#### Scenario: Schema shows auto
- **WHEN** a client lists the tools
- **THEN** the `snippets` property of `lsp_references` has type boolean, no `default`, and a description that says auto
