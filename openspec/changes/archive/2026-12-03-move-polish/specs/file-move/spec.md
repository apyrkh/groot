## MODIFIED Requirements

### Requirement: Edit request and checks
The tool SHALL open the dependent projects of the file and wait for readiness the same way `lsp_rename` does, using the old file name without extension as the name to look for. It SHALL repeat that step in the same call while the last round opened files and projects are still unloaded (more than 12 projects), so a normal move needs one call; it SHALL stop when no round opens a file or the open-file limit is reached. Files in projects that are still not loaded then SHALL make a real move refuse and a `dryRun` list them as `not searched:`, as in `lsp_rename`. It SHALL then send `workspace/willRenameFiles` with the one old and new URI. A `null` answer or an edit with no text edits SHALL mean "no import to update"; but when a real move gets no edit while the text mentions scan finds lines outside the moved file that still name the old path, the tool SHALL write nothing and return an error that says the server may not be up to date and lists those lines (a `dryRun` shows them as usual). The edit SHALL pass the same checks as an `lsp_rename` edit (root, ignored directories, overlaps, `documentChanges` wins over `changes`), and any file operation in it (create, rename, delete) SHALL refuse the whole move. Text edits of the moved file MAY name its old or its new path; both SHALL apply to its content. Unlike `lsp_rename`, an edit SHALL NOT have to replace one identifier: import paths change in many forms.

#### Scenario: Importers updated
- **WHEN** `src/util/math.ts`, imported as `./util/math` and `../util/math` and re-exported by `src/index.ts`, is moved to `src/lib/sum.ts`
- **THEN** the three import paths become `./lib/sum`, `../lib/sum` and `./lib/sum`, and the file is at the new path

#### Scenario: No importers
- **WHEN** the server answers `null` or an empty edit, and no other line names the old path
- **THEN** the file is moved, and the output says 0 edits

#### Scenario: No edit but importers left
- **WHEN** the server answers `null` and two files still import the old path
- **THEN** nothing is written, and the error lists the two import lines

#### Scenario: File operation in the edit
- **WHEN** the server's edit holds a file create
- **THEN** the result is an error naming the operation, and no file changes

#### Scenario: More dependent projects than one step opens
- **WHEN** 19 projects use the file name and a real move is called once
- **THEN** all 19 are loaded in that call and the file is moved, with no `not started` error

#### Scenario: Too many projects to keep loaded
- **WHEN** more projects use the name than the open-file limit allows
- **THEN** a real move refuses with the `not started` error and says that repeating does not help

## ADDED Requirements

### Requirement: Error texts name a move
Errors of `lsp_move_file` SHALL speak of a move, a file or the old path, and SHALL NOT say "rename" or "symbol". This covers the shared edit checks and the write step.

#### Scenario: Edit in a protected folder
- **WHEN** the server's edit changes a file under `node_modules`
- **THEN** the error is `move refused: the file is used in <path> (under node_modules); groot does not edit that`

#### Scenario: Target appears during the write
- **WHEN** the target path is created by someone else before the write
- **THEN** the error starts with `move refused, nothing written:` and does not contain the word `rename`
