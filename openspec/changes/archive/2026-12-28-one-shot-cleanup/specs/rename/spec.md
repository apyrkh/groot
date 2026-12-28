# Spec Delta

## ADDED Requirements

### Requirement: Edit of a file that the server read itself
Most files of an edit are first read by the server, and by groot only after the edit was computed. When the change time of such a file (`ctime`: a program that sets the old `mtime` back does not hide the write) is later than the start of the server, `lsp_rename` and `lsp_move_file` SHALL abort with nothing written and `<path> changed while the edit was computed (run the command again)`: the positions of the edit may belong to the older text. A file time in the future SHALL NOT count.

#### Scenario: New line above an import during a move
- **WHEN** another process adds a line at the top of an importer after the server computed the edit of `groot mv` and before groot reads that file
- **THEN** nothing is written, no folder is left, and the error names the importer

#### Scenario: Edit that keeps the old time and size
- **WHEN** that other process moves the text of the importer and sets the old size and `mtime` again (`cp -p`, `rsync -t`)
- **THEN** nothing is written, and the error names the importer

## MODIFIED Requirements

### Requirement: Rename check and edit request
The tool SHALL open the dependent projects of the symbol and wait for readiness before it asks for the edit, so cross-package uses are included. When the server supports `prepareRename`, the tool SHALL call it first, and a refusal SHALL give a clear "cannot rename here" error. When the server rejects `newName` or the rename, its message SHALL be returned as an error and nothing written. When files that use the name lie in projects that are not loaded (see read-tools "Dependents before references"), a real rename SHALL refuse with a one-line reason that names the files (at most 5, with a count) and writes nothing; a dry run SHALL go on and show the same `not searched:` lines. The reason SHALL start `rename not started, nothing written:` and SHALL name the way on with the flag: `use --dry-run for the edits known now and change the rest by hand`. It SHALL NOT say to repeat the command. When the walk limit was hit, the capped note SHALL be shown too.

#### Scenario: Not renameable position
- **WHEN** the position is not a renameable symbol (a keyword, a string, whitespace)
- **THEN** the result is an error that starts with `cannot rename`, and no file changes

#### Scenario: Invalid new name
- **WHEN** the server refuses `newName`
- **THEN** the result is an error with the reason and no file changes

#### Scenario: Server still warming up
- **WHEN** readiness hit its cap and the call is not a dry run
- **THEN** nothing is written, and the result says that the server was still loading and names `--dry-run`

## REMOVED Requirements

### Requirement: Sync after write (TS)
**Reason**: It told the server of the written files for a later call. The command ends after the write, and so does the server. The step took up to two thirds of the time of a large rename.
**Migration**: None. The next command starts a new server, which reads the new files.
