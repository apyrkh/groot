# workspace-symbol Specification

## Purpose
The `lsp_workspace_symbol` tool finds a symbol by name across the workspace when the agent has no file yet, after loading one file per project so packages with no open file are searched too.

## Requirements

### Requirement: Workspace symbol tool
The server SHALL offer `lsp_workspace_symbol` with `query` (string, required, not empty after trimming) and `limit` (integer, default 20, 1 to 100). It SHALL take no file: it searches the workspace root of the call, in every language that has source files there. The answer SHALL be plain text, one line per match in the server's order: `<name>  <label>  <path>:<line>`, with the path relative to the root and the 1-based line of the symbol. A symbol with a container SHALL be shown as `<container>.<name>`; a match without a range SHALL have no `:<line>`. Matches that lie in an ignored directory of the provider (for example `node_modules`) and duplicates SHALL be left out. So SHALL matches in a build folder (`dist`), unless the file counts as source (see ts-provider "Source in build folders").

#### Scenario: Symbol in a package with no open file
- **WHEN** the monorepo fixture has no open document and the query is `lookupToken`
- **THEN** the answer is `lookupToken  function  packages/core/src/lookup.ts:4`

#### Scenario: Several matches
- **WHEN** the query is `Token`
- **THEN** each match is on its own line with its label, path and line

#### Scenario: No match
- **WHEN** nothing matches the query
- **THEN** the answer is `no symbol matches "<query>"`

#### Scenario: Empty query
- **WHEN** the query is empty or only spaces
- **THEN** the result is the error `bad argument "query": must not be empty`

#### Scenario: Source in a folder named build
- **WHEN** `src/build/plan.ts` is tracked by git, included by the tsconfig, and exports `makePlan`
- **THEN** the query `makePlan` lists it, and `groot def makePlan` prints it

### Requirement: Labels
The label of a match SHALL come from the LSP symbol kind, and the provider's `outlineLabel` SHALL refine it from the declaration line, as for `outline`. A match the provider labels `null` (an import binding) SHALL be left out.

#### Scenario: Type alias
- **WHEN** a server reports a type alias as a class or a variable
- **THEN** the label is `type`

### Requirement: Limit
At most `limit` matches SHALL be listed. When more remain, the last line SHALL say how many (`+N more → --limit <n> or a longer query`; at the largest limit, `+N more → a longer query`).

#### Scenario: Cut
- **WHEN** 5 matches exist and `limit` is 2
- **THEN** 2 lines are shown, then `+3 more → --limit 5 or a longer query`

### Requirement: Project warm-up
Before the search, the tool SHALL make sure the server has loaded what the search needs. For an engine flagged `workspaceSymbolPerProject`, it SHALL open one file in each project that has no open document, found with the provider's `projectMarkers` and `projectKey` (the shallowest file of each project, projects with shallow files first; a file the provider calls auxiliary, such as a tool config, only when its project has no other file), at most the project cap of the process per call (16 in a long-lived core, 100 in a one-shot process such as the shell command) and never past the open-file limit, so the warm-up closes no document; the opened files SHALL be tracked by the document store like any other, and the call SHALL wait for readiness after opening. For an engine flagged `workspaceSymbolQueryProjects` (it loads projects that groot cannot see, so groot loads what the query needs), it SHALL read the source files of the projects that have no open document and open, in each project that has a file whose text holds the query (any case), the first such file in warm-up order, with the same bounds, notes and readiness wait; a project with no such file is not opened, because it cannot declare the query's name; a file the provider calls isolated (no config owns it) is never that file and, when open, does not make its project count as loaded, because opening it loads an inferred project, not the package's; a file too large to read counts as holding the query. For any other engine it SHALL open one file when none is open, because the server needs one; a flagged engine with nothing to open gets that file too. When projects are left out, the answer SHALL end with `(searched <loaded> of <projects> projects; use a longer query, or rg for the rest)`; in a long-lived core (not one-shot; no front end runs one), where a repeat loads more, the note SHALL be `(searched <loaded> of <projects> projects; repeat the command to load more, or use a longer query, or rg for the rest)`; or with `(searched <loaded> of <projects> projects; the open-file limit is reached, use rg for the rest)` when the open-file limit left them out; when the scan limit cut the tree instead, with `(workspace too large to scan fully; some projects may not be searched)`. In a long-lived core, a repeat of the command SHALL continue with the projects that are still not open. When the provider marks every source file of the root as isolated (for TS: no project config at all), the warm-up SHALL also open the files whose text holds the query (any case), whole-word matches first, then in warm-up order; open files that hold the query stay open, and new opens MAY close other documents (such as files of an earlier query), so the query files never exceed the open-file limit; when matching files stay closed, the answer SHALL end with `(<N> more files hold the query but stayed closed at the open-file limit; use a longer query or rg)`. When the projects or the scan limit also left something out, the answer SHALL end with both lines, the files line first. In any other root this extra step SHALL NOT run.

#### Scenario: One file per project
- **WHEN** a flagged engine serves 4 projects with no open document
- **THEN** one file of each project is open after the call and no note is added

#### Scenario: Cap
- **WHEN** a flagged engine serves 20 projects
- **THEN** 16 files are opened and the answer of a long-lived core ends with `(searched 16 of 20 projects; repeat the command to load more, or use a longer query, or rg for the rest)`; a second call opens the other 4 and has no note

#### Scenario: Tool config at a package root
- **WHEN** a package's shallowest file is a tool config outside its tsconfig (`vitest.config.ts`) and the package has a source file
- **THEN** the source file is opened, and the package's symbols are found on ts-ls and tsgo

#### Scenario: Open-file limit
- **WHEN** a flagged engine serves more projects than the open-file limit (50) and the call is repeated
- **THEN** no document is closed by the warm-up, and once 50 documents are open the answer ends with `(searched 50 of <projects> projects; the open-file limit is reached, use rg for the rest)`

#### Scenario: Engine that searches everything
- **WHEN** the engine is not flagged and 5 projects have no open document
- **THEN** one file is opened

#### Scenario: Name lookup with no project config
- **WHEN** a plain JavaScript root has no `tsconfig.json` or `jsconfig.json` and `lonelyName` is declared in a file that nothing imports
- **THEN** `groot def lonelyName` finds it, on tsgo and on ts-ls

#### Scenario: More matching files than the open-file limit
- **WHEN** every file is isolated and 60 files hold the query, with none open
- **THEN** 50 documents are open after the call and the answer ends with `(10 more files hold the query but stayed closed at the open-file limit; use a longer query or rg)`

#### Scenario: A later query after a broad one
- **WHEN** every file is isolated, a broad query left 50 documents open, and a later query is held only by a file that is not open
- **THEN** that file is opened, closing a document of the earlier query

#### Scenario: Both limits
- **WHEN** matching files stayed closed at the open-file limit and the scan limit cut the tree
- **THEN** the answer ends with the `files hold the query` line and then the `workspace too large to scan fully` line

#### Scenario: Query engine
- **WHEN** an engine flagged `workspaceSymbolQueryProjects` serves 6 projects, and files of 2 projects other than the warm-up file's hold the query
- **THEN** the file that holds the query in each of those 2 projects is opened, the other projects stay closed, no note is added, and the exact-name list is not cut

#### Scenario: Query engine over the cap
- **WHEN** such an engine serves 21 projects and 19 of them, not the warm-up file's, hold the query
- **THEN** 16 of them are opened, the answer of a long-lived core ends with `(searched 18 of 21 projects; repeat the command to load more, or use a longer query, or rg for the rest)`, the exact-name list is cut, and a second call opens the other 3 and has no note

#### Scenario: Query engine and a file no config owns
- **WHEN** such an engine serves a package whose first file that holds the query, in warm-up order, is isolated, and a later file of the package holds the query too
- **THEN** the later file is opened, not the isolated one

#### Scenario: Query engine and a file too large to read
- **WHEN** such an engine serves a package whose only file is over the size limit
- **THEN** that file is opened

### Requirement: Missing support
When no server of the root has the `workspaceSymbol` capability, the call SHALL fail with `this language server has no workspace symbol support; use rg`. When the root has no source file of a supported language, it SHALL fail with `no source files of a supported language in the workspace`.

#### Scenario: No capability
- **WHEN** the server has no `workspaceSymbol` capability
- **THEN** the result is the error `this language server has no workspace symbol support; use rg`

### Requirement: Stray files of a language
When several languages have source files in the root, a workspace-wide search SHALL skip a language that has no project marker of its own while another language has one, so a few scripts of one language in a repo of another start no server. When no language has a marker, every language with files SHALL be searched.

#### Scenario: Script in another language's repo
- **WHEN** the root has a project of one language and a single file of a second language with no project marker
- **THEN** `lsp_workspace_symbol` starts no server for the second language

#### Scenario: Both have projects
- **WHEN** the second language gets a project marker too
- **THEN** both languages are searched

### Requirement: Files that no config owns, in a root with configs
When the provider marks some source files of the root as isolated and others not (TS: a repo with a `tsconfig.json` or `jsconfig.json`, and files such as `scripts/*.ts` outside every `include`), the warm-up SHALL also open the isolated files whose text holds the query (any case), whole-word matches first, then in warm-up order, after the project opens and never past the open-file limit (the documents already open count against it). The files left closed SHALL be reported with the same line as in a root where every file is isolated (`(<N> more files hold the query but stayed closed at the open-file limit; use a longer query or rg)`) and SHALL cut the exact-name list. When no file is isolated, this step SHALL NOT run.

#### Scenario: Declaration in `scripts/`
- **WHEN** a root has a `tsconfig.json` with `include: ["index.ts"]`, and `scripts/tool.ts` (outside it) declares `buildAll`
- **THEN** `groot refs buildAll` finds the declaration, with exit code 0

#### Scenario: A second declaration in a project
- **WHEN** `index.ts` declares `buildAll` too
- **THEN** `groot rename buildAll <new>` lists both and exits 2, and nothing is written

### Requirement: Main checkout copies in a git worktree
When the workspace root is a linked git worktree (its `.git` is a file that names a git dir whose common dir is `<main>/.git`), a match whose file lies outside the root and inside `<main>` SHALL be left out when the matches also hold the same name on the same line in the file at the same path relative to the root. Such a match is the same symbol seen through the main checkout, not a second symbol. It SHALL not count in the total. The search data SHALL keep, for each left-out match, the file inside the root and the path of the left-out file, so a front end can also ask at the left-out copy. In a plain checkout, and for a match outside the root with no such copy inside, nothing SHALL change.

#### Scenario: Worktree without its own install
- **WHEN** the root is a worktree at `<main>/.claude/worktrees/x`, the worktree has no `node_modules`, the main checkout links a workspace package in its `node_modules`, and the query is `homeTitle`
- **THEN** the answer is one line, `homeTitle  function  packages/domain/src/home.ts:5`, on tsgo and on typescript-language-server

#### Scenario: Plain checkout
- **WHEN** the same query runs in the main checkout
- **THEN** the answer is the same one line as before this change

### Requirement: Member and top-level data
Each match in the search data SHALL say whether it is a member (its symbol kind is method, property, field or enum member) and whether it is top level (not a member and without a container). The text of the answer SHALL not change.

#### Scenario: Function and same-named members
- **WHEN** `hiddenIds` is a top-level function in one file, and an interface property, a class method, a type-literal property and an enum member in another
- **THEN** the data marks the function as top level and not a member, and the four others as members
