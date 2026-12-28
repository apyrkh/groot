# Spec Delta

## MODIFIED Requirements

### Requirement: Edit request and checks
The tool SHALL open the dependent projects of the file and wait for readiness the same way `lsp_rename` does, using the old file name without extension as the name to look for. It SHALL repeat that step in the same call while the last round opened files and projects are still unloaded (more than 100), so a normal move needs one call; it SHALL stop when no round opens a file or the open-file limit is reached. Files in projects that are still not loaded then SHALL make a real move refuse and a `dryRun` list them as `not searched:`, as in `lsp_rename`. It SHALL then send `workspace/willRenameFiles` with the one old and new URI. A `null` answer or an edit with no text edits SHALL mean "no import to update"; but when a real move gets no edit while the text mentions scan finds lines outside the moved file that still name the old path, the tool SHALL write nothing and return an error that says the server does not see those lines as imports and lists them; it SHALL NOT say to run the command again, as a new server gives the same answer (a `dryRun` shows them as usual). The edit SHALL pass the same checks as an `lsp_rename` edit (root, ignored directories, overlaps, `documentChanges` wins over `changes`), and any file operation in it (create, rename, delete) SHALL refuse the whole move. Text edits of the moved file MAY name its old or its new path; both SHALL apply to its content. Unlike `lsp_rename`, an edit SHALL NOT have to replace one identifier: import paths change in many forms.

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
- **WHEN** more projects use the file name than one step opens, and all fit the open-file limit
- **THEN** all of them are loaded in that call and the file is moved, with no `not started` error

#### Scenario: Too many projects to keep loaded
- **WHEN** more projects use the name than the open-file limit allows
- **THEN** a real move refuses with the `not started` error that says that they cannot all stay loaded at once

## REMOVED Requirements

### Requirement: Sync after the move (TS)
**Reason**: It told the server of the move for a later call. The command ends after the write, and so does the server.
**Migration**: None. The note that asked to run `groot check` after a failed sync is gone with it. The next command starts a new server.
