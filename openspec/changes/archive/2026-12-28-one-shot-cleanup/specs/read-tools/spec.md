# Spec Delta

## ADDED Requirements

### Requirement: Asked place moved during the command
When the file that has to be sent again is the asked one, and the text of the asked line is no longer at its line, the tool SHALL stop with `<path> changed while the command ran (run the command again)`: another symbol may be at the old place. A file deleted meanwhile SHALL NOT fail the call. `refs --tests` SHALL check for edited files before it looks for the tests.

#### Scenario: Asked file edited
- **WHEN** the asked file gets a new line at the top while `groot refs` runs, and a reference lies in it
- **THEN** the call fails with that error, and lists no uses of another symbol

#### Scenario: Open file deleted
- **WHEN** a file that groot opened for the search is deleted before the answer is printed
- **THEN** the references in the other files are listed

## MODIFIED Requirements

### Requirement: lsp_references output
`lsp_references` SHALL print `<symbol>: <N> refs in <M> files`, plus ` (showing a-b)` when the page is not the whole list, then the references of the page grouped by file (sorted by path, then position). `limit` (integer, default 100, at most 200) and `offset` (integer, default 0) page the list. `includeDeclaration` defaults to false. groot SHALL ask the server with the declaration included and, when `includeDeclaration` is false, drop the locations that `textDocument/definition` returns for the same position, so the list is the same whether it is asked from the declaration, a use site or an import line. No result SHALL print `no references found for <symbol> at <line>:<col>`. An `offset` past the end SHALL say how many refs exist.

Each reference on the page SHALL carry its enclosing name: the deepest node of the file's `outline` tree (the same nodes `outline` builds, with the provider's labels and no locals of functions) whose range holds the reference, skipping nodes whose name is not a plain identifier (letters, digits, `_`, `$`, `#`). A reference on an import line (when the provider can tell import lines) SHALL have no name, and a file whose references on the page are all on import lines SHALL NOT be asked for symbols. When the name is declared more than once in that file's outline, it SHALL be qualified by its containers, joined with `.` (`Context.invoke`). A failed or slow symbols request SHALL leave the names of that file out and SHALL NOT fail the call.

`snippets` is a boolean with no default value. When it is not given, it is auto: snippets are on when the total reference count is 10 or fewer, and off when it is more. The total is used, not the page size, so every page of a long result has the same form.

- **Snippets on:** each file path is on its own line, followed by one line per reference: `<line>:<col>`, then `in <name>: ` when the reference has an enclosing name, then the trimmed source line, at most 100 characters.
- **Snippets off** (auto or `false`): one line per file: the path, two spaces, then runs. A run is a maximal sequence of the file's references (in position order) with the same enclosing name; it prints the name and a space when there is one, then its positions separated by one space. Runs are joined with ` · `. For example `src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39`.

When refs remain, a line SHALL say `+K more → --offset <next>`. When auto turned snippets off, the hint `--snippets for source lines` SHALL be printed: joined to the paging line as `+K more → --offset <next> · --snippets for source lines`, or on its own line when no refs remain. An explicit `snippets: false` SHALL NOT print this hint.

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
- **THEN** each file is one line with its runs, and the last line is `+3 more → --offset 20 · --snippets for source lines`

#### Scenario: Auto off on a short last page
- **WHEN** `snippets` is not given, the total is 23 and the page is the last one (3 refs, `offset=20`)
- **THEN** the output uses the compact form and its last line is `--snippets for source lines`

#### Scenario: Auto off with the whole list on one page
- **WHEN** `snippets` is not given and the whole list has 15 refs on one page
- **THEN** the output uses the compact form and its last line is `--snippets for source lines`

#### Scenario: Snippets false
- **WHEN** `snippets` is `false` on a page of any size
- **THEN** the output uses the compact form with no snippets hint

#### Scenario: Snippets true
- **WHEN** `snippets` is `true` on a page of 30 refs
- **THEN** every reference has its source line

#### Scenario: Schema shows auto
- **WHEN** `groot --help` is read (no tool schema shows `snippets` any more)
- **THEN** the `refs` line shows `--snippets` and `--no-snippets`, and neither is the default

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

### Requirement: Dependents before references (TS)
`lsp_references` SHALL open one file per dependent project (see lifecycle) and wait for readiness before it queries. It SHALL repeat the query until two answers have the same count (at most 3 extra tries) when files were opened or the first answer was empty. When the first readiness wait hit its cap, or there is no identifier at the position, it SHALL skip this step and not wait again. Groups with a project config SHALL be picked before isolated files (see ts-provider). Open isolated files that use the name SHALL be touched before new files open, and new files SHALL open only while they and those files fit the open-file limit minus 2 (room for the call's own files), so no needed document is closed. When files that use the name lie in projects that are not loaded after the step (cut by the cap of 100 files or the open-file limit), the answer SHALL end with `not searched: <file> — N mentions` lines (at most 5, one per unloaded project; comments and strings count, so the word is "mentions") and one line with the rest count and the way on: `search these files as text`. Files that mention the name and have no result in loaded projects are not listed: on medium repos they are mostly comments or other symbols with the same name (measured on hono: 2 to 41 such files per query, all false alarms).

#### Scenario: Monorepo
- **WHEN** references are asked for a symbol of `core` on a cold server
- **THEN** the uses in `app-a`, `app-b` and the `app-b` test file are all returned

### Requirement: Fresh results after outside edits
Another process may edit a file while a command runs. When a result of `lsp_definition`, `lsp_references` or `symbol_brief` lies in a workspace source file whose text on disk differs from the one groot gave the server, or, for a file that groot did not open, when a result range no longer covers one whole identifier on disk, the tool SHALL sync that file and query again in the same call.

#### Scenario: Target file edited by another tool
- **WHEN** a file groot never opened gets new lines at the top while the server runs, and `lsp_definition` is called right after
- **THEN** the answer shows the new line of the definition

#### Scenario: Open target file edited
- **WHEN** a file that an earlier name of the command opened gets new lines at the top, and a later name is defined in it
- **THEN** the answer shows the new line of the definition
