## MODIFIED Requirements

### Requirement: Support check
The tool SHALL use the server only when it declared `workspace/willRenameFiles` support in its capabilities. Otherwise it SHALL return a one-line error that names the engine, says that it cannot update imports for a file move, and advises to move the file by hand and run `groot check` on the importers; nothing SHALL be written. An engine MAY refuse a kind of move it is known to get wrong, with a one-line reason; the tool SHALL return that reason as the error and write nothing. The tool itself SHALL hold no language rules for this.

#### Scenario: Server without support
- **WHEN** the Python root is served by `pyright`, which has no `willRenameFiles`
- **THEN** the result is an error that names `pyright` and says the move is not supported, and no file changes

#### Scenario: Move to another folder on basedpyright
- **WHEN** a Python file is moved to another folder and `basedpyright` serves the root
- **THEN** the result is the engine's error (only a rename in the same folder is supported), and no file changes

#### Scenario: New package on jdtls
- **WHEN** a dry run moves a Java file into a folder that does not exist
- **THEN** the result is the engine's error (run without `--dry-run`: `groot mv` creates the folder first), and no file changes

#### Scenario: New package on jdtls, real move
- **WHEN** a real move puts a Java file into a folder that does not exist
- **THEN** the folder is created and announced first, and the `package` line and the imports are updated

### Requirement: Sync after the move
After a real move, the server SHALL hear of it: the old path closed, a `workspace/didChangeWatchedFiles` with the old path deleted, the new path created and every edited file changed (as a client file watcher would send), a `workspace/didRenameFiles` when the server declared it, the new path opened, and every edited file synced (`didChange`). A failure in this step SHALL NOT undo the write: the answer SHALL say the move was applied and add one note to run `groot check`, and one warning line SHALL be logged to stderr.

#### Scenario: Follow-up call
- **WHEN** `groot check` runs on an importer after a move
- **THEN** it reports no "cannot find module" error for the moved file

#### Scenario: Move back on jdtls
- **WHEN** a Java file is moved to a new package and then moved back
- **THEN** both moves update the `package` line and the imports, and a later class rename succeeds
