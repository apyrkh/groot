## MODIFIED Requirements

### Requirement: Edit validation
The tool SHALL accept `changes` and `documentChanges` with text edits. When an edit has a non-empty `documentChanges`, the tool SHALL use only them and ignore `changes` (the LSP rule; jdtls sends both). It SHALL also accept a file rename operation when the engine asked for file renames (groot then declares `documentChanges` and the resource operations `create`, `rename` and `delete`, because jdtls sends a file rename only when all three are declared). A file rename SHALL be accepted only when its source is an existing file, both paths are inside the root and not in an ignored directory, and the target does not exist. Text edits of a renamed file MAY name its old or its new path; both SHALL apply to its content. An edit that covers several uses at once (jdtls merges the edits of a file into one wide edit) SHALL be split into one edit per use when its only change is the old name to the new name at whole-identifier places; any other edit SHALL still have to replace exactly the old name. The tool SHALL refuse the whole rename, with a clear message and no write, when the edit holds a create or delete operation, a file rename that breaks a rule above or comes from an engine that did not ask for it, a file outside the workspace root, or a file under `node_modules`, `.git` or another ignored directory, or when edits of one file overlap.

#### Scenario: Resource operation
- **WHEN** the server answers with a file create, or with a file rename although the engine did not ask for file renames
- **THEN** the result is an error naming the operation and no file changes

#### Scenario: File rename
- **WHEN** an engine that asked for file renames answers with text edits for `Base.java` and `Derived.java` and a rename of `Base.java` to `Root.java`
- **THEN** the edits are applied and `Base.java` is replaced by `Root.java` with the edited content

#### Scenario: Wide edit
- **WHEN** the server sends one edit from the import of `Base` to its use 2 lines below, whose new text differs only in `Base` → `Root` at those two places
- **THEN** the rename applies two edits, and the output lists both positions

#### Scenario: Target exists
- **WHEN** the file rename target already exists
- **THEN** the result is an error naming the target and no file changes

#### Scenario: Edit outside the root
- **WHEN** an edit targets a file outside the workspace root or under `node_modules`
- **THEN** the result is an error naming the path and no file changes

### Requirement: Atomic write and rollback
Each file SHALL be written to a temp file in its own directory (for a renamed file, the directory of its new path) and renamed over the original or onto the new path, keeping its file mode. A renamed file's old path SHALL be removed only after every file is in place. The BOM and the line endings of the original SHALL be kept. If any step fails, the files already replaced SHALL be restored to their old content, a new path SHALL be removed, an old path SHALL be restored, and the temp files removed. If a restore is impossible, the message SHALL name that file.

#### Scenario: Write failure
- **WHEN** the replace of the second file fails
- **THEN** the first file is restored, no temp file is left, and the result is an error

#### Scenario: Write failure with a file rename
- **WHEN** a rename moves `Base.java` to `Root.java` and the replace of another file fails
- **THEN** `Base.java` has its old content, `Root.java` does not exist, and the result is an error

#### Scenario: BOM and CRLF
- **WHEN** a renamed file has a BOM and CRLF line endings
- **THEN** after the rename it still has both, and only the symbol text changed

### Requirement: Sync after write
After a write, the tool SHALL sync every written file through the document store, so the server gets a `didChange` with a higher version. For a renamed file, the old path SHALL be synced (so the server gets `didClose`) and the new path opened.

#### Scenario: Follow-up call
- **WHEN** `lsp_references` or `lsp_diagnostics` is called after a rename
- **THEN** it sees the new name and a clean project

#### Scenario: Follow-up call after a file rename
- **WHEN** `lsp_references` is called on `Root.java` after `Base.java` was moved
- **THEN** it lists the uses of `Root`, and `Base.java` is not open in the server

### Requirement: Output format
The output SHALL start with `Renamed <old> → <new>: N edit(s) in M file(s) (applied)`, or with `Would rename <old> → <new>: N edit(s) in M file(s) (dry run, nothing written)` when `dryRun` is true. It SHALL be followed by one line per file, in path order: `<path>: <line>:<col>, <line>:<col>`, with 1-based positions in the text before the rename and paths relative to the root (the old path for a renamed file). Each file rename SHALL add one line after the file list: `file <old path> → <new path>`. At most 30 files and 8 positions per file SHALL be listed; every cut SHALL say how many are left. Edits whose new text is more than `newName` SHALL be listed in one `(old name kept at ...)` line. `dryRun` SHALL write nothing and touch no file.

#### Scenario: Applied
- **WHEN** a rename is applied
- **THEN** the first line ends with `(applied)` and the list matches the files changed

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** the first line starts with `Would rename`, the list is the same as for a real run, and no file or its mtime changes

#### Scenario: File line
- **WHEN** a rename moves `src/app/Base.java` to `src/app/Root.java`
- **THEN** the output has the line `file src/app/Base.java → src/app/Root.java`, in a dry run too
