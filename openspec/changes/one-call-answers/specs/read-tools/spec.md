## MODIFIED Requirements

### Requirement: Common input and notes
`lsp_definition`, `lsp_hover` and `lsp_references` SHALL take `file`, `line`, `symbol`, `column` and `occurrence` as in the position-resolution spec. Only `file` SHALL be required by the schema; without `line`, `symbol` names a symbol declared in `file` (position-resolution, "Name in a file without line"). Resolution notes (`(resolved at line N)`, `(N more on line: cols ...)`) SHALL be printed on their own line after the answer. A resolution error SHALL be returned as `isError: true`. When the server was not ready at its cap, the answer SHALL end with the warming note and SHALL NOT be a silent empty answer.

#### Scenario: Drifted line
- **WHEN** the symbol is two lines away from the given line
- **THEN** the answer is correct and ends with `(resolved at line N)`

#### Scenario: Symbol not found
- **WHEN** the symbol is not within 3 lines
- **THEN** the result is an error with the line text and the tool does not query the server

#### Scenario: Warming
- **WHEN** readiness hits its cap
- **THEN** the answer ends with `(server warming up, Ns — retry)`

#### Scenario: Schema
- **WHEN** a client lists the tools
- **THEN** each of the three tools has `file` as its only required property

### Requirement: lsp_definition output
`lsp_definition` SHALL print `<symbol> → <path>:<line>:<col>` and, on the next line, the trimmed source line of the definition (at most 120 characters). Paths are relative to the workspace root; a path outside the root is printed absolute. Several definitions SHALL be listed, at most 5 per page, followed by `+N more → offset=<next>`. No result SHALL print `no definition found for <symbol> at <line>:<col>`.

`lsp_definition` SHALL take an optional boolean `body` (default false). Its description SHALL say in a few words that it returns the source of the definition instead of a Read. With `body: true`:

- The body target is the shown target whose symbol has the most lines; ties go to the first. A target's symbol is the deepest `textDocument/documentSymbol` entry of the target file (any depth) whose `selectionRange` holds the target position. The target file SHALL be synced without a second readiness wait.
- The body target's arrow line SHALL end with ` (lines <a>-<b>)`, the symbol's `range`, and its source line SHALL be replaced by the lines of that range, each indented two spaces, with no line numbers, each cut at 200 characters with `…`.
- At most 60 body lines SHALL be printed. When the range is longer, the next line SHALL be `  +<K> more lines → Read lines <a>-<b>` for the lines not shown, with ` or outline` added when the symbol has members.
- The other targets SHALL keep the two-line form.
- When no shown target has a symbol, the answer SHALL be the one without `body`, followed by `(no body: the server has no symbol at the definition)`. A target outside the workspace files (a non-file URI) SHALL get `(no body: library source)` instead.

`body` SHALL apply to every `kind`.

#### Scenario: Single definition
- **WHEN** the symbol is imported from another file
- **THEN** the output is the arrow line and the signature line of the declaration

#### Scenario: Cross-package definition
- **WHEN** the symbol comes from another package of the monorepo
- **THEN** the path is relative to the monorepo root

#### Scenario: No definition
- **WHEN** the server returns no location
- **THEN** the output is the `no definition found` line

#### Scenario: Body of a function
- **WHEN** `body` is true and the definition is a 12-line function declared as an arrow function in a const
- **THEN** the arrow line ends with `(lines a-b)` for the whole declaration, and the 12 lines follow, indented two spaces

#### Scenario: Body over the cap
- **WHEN** `body` is true and the definition is a class of 500 lines
- **THEN** 60 lines are printed, then `+440 more lines → Read lines <a>-<b> or outline`

#### Scenario: Overloads
- **WHEN** `body` is true and the server returns an overload signature and the implementation as targets
- **THEN** the body is that of the implementation, and the signature target keeps its one-line form

#### Scenario: No symbol at the target
- **WHEN** `body` is true and the target file has no document symbol at the target
- **THEN** the answer is the plain one, followed by `(no body: the server has no symbol at the definition)`

#### Scenario: Body off by default
- **WHEN** `body` is not given
- **THEN** the output is the same as before this change

### Requirement: lsp_references output
`lsp_references` SHALL print `<symbol>: <N> refs in <M> files`, plus ` (showing a-b)` when the page is not the whole list, then the references of the page grouped by file (sorted by path, then position). `limit` (integer, default 100, at most 200) and `offset` (integer, default 0) page the list. `includeDeclaration` defaults to false. groot SHALL ask the server with the declaration included and, when `includeDeclaration` is false, drop the locations that `textDocument/definition` returns for the same position, so the list is the same whether it is asked from the declaration, a use site or an import line. No result SHALL print `no references found for <symbol> at <line>:<col>`. An `offset` past the end SHALL say how many refs exist.

Each reference on the page SHALL carry its enclosing name: the deepest node of the file's `outline` tree (the same nodes `outline` builds, with the provider's labels and no locals of functions) whose range holds the reference, skipping nodes whose name is not a plain identifier (letters, digits, `_`, `$`, `#`). A reference on an import line (when the provider can tell import lines) SHALL have no name, and a file whose references on the page are all on import lines SHALL NOT be asked for symbols. When the name is declared more than once in that file's outline, it SHALL be qualified by its containers, joined with `.` (`Context.invoke`). A failed or slow symbols request SHALL leave the names of that file out and SHALL NOT fail the call.

`snippets` is a boolean with no default value. When it is not given, it is auto: snippets are on when the total reference count is 10 or fewer, and off when it is more. The total is used, not the page size, so every page of a long result has the same form. The JSON schema SHALL show no `default` for `snippets`, and its description SHALL say that it is auto.

- **Snippets on:** each file path is on its own line, followed by one line per reference: `<line>:<col>`, then `in <name>: ` when the reference has an enclosing name, then the trimmed source line, at most 100 characters.
- **Snippets off** (auto or `false`): one line per file: the path, two spaces, then runs. A run is a maximal sequence of the file's references (in position order) with the same enclosing name; it prints the name and a space when there is one, then its positions separated by one space. Runs are joined with ` · `. For example `src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39`.

When refs remain, a line SHALL say `+K more → offset=<next>`. When auto turned snippets off, the hint `snippets=true for source lines` SHALL be printed: joined to the paging line as `+K more → offset=<next> · snippets=true for source lines`, or on its own line when no refs remain. An explicit `snippets: false` SHALL NOT print this hint.

#### Scenario: Cross-package references
- **WHEN** the symbol is used in two other packages, including a spec project
- **THEN** all uses are listed and none is missing

#### Scenario: Same list from any position
- **WHEN** `lsp_references` is called with default options from the declaration, from a use site, and from an import line of the same symbol
- **THEN** all three answers are equal, and none lists the declaration

#### Scenario: Truncation
- **WHEN** there are more refs than `limit`
- **THEN** the header shows the range, and the paging line gives the count left and the next offset

#### Scenario: Paging
- **WHEN** the call repeats with the printed `offset`
- **THEN** the next refs are listed, with no overlap

#### Scenario: Whole list on one page
- **WHEN** all refs fit in `limit`
- **THEN** the header has no `(showing a-b)` part

#### Scenario: Default page
- **WHEN** a symbol has 69 refs and `limit` is not given
- **THEN** all 69 are on one page

#### Scenario: Auto snippets on a short page
- **WHEN** `snippets` is not given and the total is 10 refs or fewer
- **THEN** every reference has its source line, and there is no snippets hint

#### Scenario: Auto snippets off on a long page
- **WHEN** `snippets` is not given, the list has 23 refs and `limit` is 20
- **THEN** each file is one line with its runs, and the last line is `+3 more → offset=20 · snippets=true for source lines`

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

#### Scenario: Enclosing names in the compact form
- **WHEN** a file imports the symbol on line 3 and uses it twice in function `run` and once in method `start` of class `App`
- **THEN** the file's line is `<path>  3:10 · run <pos> <pos> · start <pos>`

#### Scenario: Repeated name is qualified
- **WHEN** a reference is in method `invoke` of class `Context`, and the same file also declares `Command.invoke`
- **THEN** its run is named `Context.invoke`

#### Scenario: Anonymous callback
- **WHEN** a reference is inside a test callback that the server names `describe('x') callback`, at module level
- **THEN** the reference has no name

#### Scenario: Import-only file
- **WHEN** every reference of a file on the page is on an import line
- **THEN** the file gets no `documentSymbol` request and its positions have no name

#### Scenario: Names resolve back
- **WHEN** an agent passes a printed enclosing name as `symbol`, with the same `file` and no `line`, to `lsp_definition`
- **THEN** it resolves to that enclosing symbol, unless the file declares the same qualified name twice, in which case the candidates are listed
