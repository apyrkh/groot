## MODIFIED Requirements

### Requirement: Limit
At most `limit` matches SHALL be listed. When more remain, the last line SHALL say how many (`+N more → --limit <n> or a longer query`; at the largest limit, `+N more → a longer query`).

#### Scenario: Cut
- **WHEN** 5 matches exist and `limit` is 2
- **THEN** 2 lines are shown, then `+3 more → --limit 5 or a longer query`

### Requirement: Project warm-up
Before the search, the tool SHALL make sure the server has loaded what the search needs. For an engine flagged `workspaceSymbolPerProject`, it SHALL open one file in each project that has no open document, found with the provider's `projectMarkers` and `projectKey` (the shallowest file of each project, projects with shallow files first; a file the provider calls auxiliary, such as a tool config, only when its project has no other file), at most the project cap of the process per call (16 in the MCP server, 100 in a one-shot process) and never past the open-file limit, so the warm-up closes no document; the opened files SHALL be tracked by the document store like any other, and the call SHALL wait for readiness after opening. For an engine flagged `workspaceSymbolQueryProjects` (it loads projects that groot cannot see, so groot loads what the query needs), it SHALL read the source files of the projects that have no open document and open, in each project that has a file whose text holds the query (any case), the first such file in warm-up order, with the same bounds, notes and readiness wait; a project with no such file is not opened, because it cannot declare the query's name; a file the provider calls isolated (no config owns it) is never that file and, when open, does not make its project count as loaded, because opening it loads an inferred project, not the package's; a file too large to read counts as holding the query. For any other engine it SHALL open one file when none is open, because the server needs one; a flagged engine with nothing to open gets that file too. When projects are left out, the answer SHALL end with `(searched <loaded> of <projects> projects; use a longer query, or rg for the rest)`; in a process that stays alive (the MCP server), where a repeat loads more, the note SHALL be `(searched <loaded> of <projects> projects; repeat the command to load more, or use a longer query, or rg for the rest)`; or with `(searched <loaded> of <projects> projects; the open-file limit is reached, use rg for the rest)` when the open-file limit left them out; when the scan limit cut the tree instead, with `(workspace too large to scan fully; some projects may not be searched)`. In a process that stays alive, a repeat of the command SHALL continue with the projects that are still not open. When the provider marks every source file of the root as isolated (for TS: no project config at all), the warm-up SHALL also open the files whose text holds the query (any case), whole-word matches first, then in warm-up order; open files that hold the query stay open, and new opens MAY close other documents (such as files of an earlier query), so the query files never exceed the open-file limit; when matching files stay closed, the answer SHALL end with `(<N> more files hold the query but stayed closed at the open-file limit; use a longer query or rg)`. When the projects or the scan limit also left something out, the answer SHALL end with both lines, the files line first. In any other root this extra step SHALL NOT run.

#### Scenario: One file per project
- **WHEN** a flagged engine serves 4 projects with no open document
- **THEN** one file of each project is open after the call and no note is added

#### Scenario: Cap
- **WHEN** a flagged engine serves 20 projects
- **THEN** 16 files are opened and the answer of the MCP server ends with `(searched 16 of 20 projects; repeat the command to load more, or use a longer query, or rg for the rest)`; a second call opens the other 4 and has no note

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
- **THEN** 16 of them are opened, the answer of the MCP server ends with `(searched 18 of 21 projects; repeat the command to load more, or use a longer query, or rg for the rest)`, the exact-name list is cut, and a second call opens the other 3 and has no note

#### Scenario: Query engine and a file no config owns
- **WHEN** such an engine serves a package whose first file that holds the query, in warm-up order, is isolated, and a later file of the package holds the query too
- **THEN** the later file is opened, not the isolated one

#### Scenario: Query engine and a file too large to read
- **WHEN** such an engine serves a package whose only file is over the size limit
- **THEN** that file is opened
