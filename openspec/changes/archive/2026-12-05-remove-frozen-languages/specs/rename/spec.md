## MODIFIED Requirements

### Requirement: Atomic write and rollback
Each file SHALL be written to a temp file in its own directory (for a moved file, the directory of its new path) and renamed over the original or onto the new path, keeping its file mode. A moved file's old path SHALL be removed only after every file is in place. The BOM and the line endings of the original SHALL be kept. If any step fails, the files already replaced SHALL be restored to their old content, a new path SHALL be removed, an old path SHALL be restored, and the temp files removed. If a restore is impossible, the message SHALL name that file. A rename moves no file; `lsp_move_file` uses the same write.

#### Scenario: Write failure
- **WHEN** the replace of the second file fails
- **THEN** the first file is restored, no temp file is left, and the result is an error; an OS error text in it names the file it was meant for, never the temp file

#### Scenario: Write failure with a file rename
- **WHEN** a write moves `Base.ts` to `Root.ts` (a file move) and the replace of another file fails
- **THEN** `Base.ts` has its old content, `Root.ts` does not exist, and the result is an error

#### Scenario: BOM and CRLF
- **WHEN** a renamed file has a BOM and CRLF line endings
- **THEN** after the rename it still has both, and only the symbol text changed

### Requirement: Text mentions not renamed
After the edit is planned, `lsp_rename` (applied or `dryRun`) SHALL scan the source files that the provider claims, outside its ignored directories and up to the 1 MB file size limit, for the old name as a whole word, and SHALL list each line that holds a match at a place the rename does not edit. The scan SHALL be a plain text scan with no new dependency and SHALL use the same whole-word rule as the dependents step. It SHALL run on the text before the write and SHALL be language-neutral: the tool SHALL NOT classify the mentions. The list SHALL come after the `(old name kept ...)` line and before the notes, as a header line `text mentions not renamed (N lines in M files):` and then one line per mention, `<path>:<line>: <source line>`; lines in files that the rename also edits SHALL come first, then lines in other files, each group in path then line order; the source line trimmed and cut at 100 characters with `…`, with the cut window keeping the first match of the name in view. At most 10 mention lines SHALL be shown; a cut SHALL say `+N more in M files`. Nothing SHALL be printed when there is no mention. A cancelled call or an unreadable file SHALL NOT change the rename result.

#### Scenario: Comment and test title left
- **WHEN** a rename leaves the old name in a comment and in a test title
- **THEN** the output ends its edit lines with `text mentions not renamed (2 lines in 2 files):` and the two `<path>:<line>: <text>` lines, and the files are unchanged at those places

#### Scenario: Untyped call
- **WHEN** a rename cannot link a call on an untyped value (`ctx.invoke(...)` where `ctx` is `any`)
- **THEN** that line is listed as a text mention

#### Scenario: Many mentions
- **WHEN** 25 lines in 6 files mention the old name
- **THEN** 10 lines are shown, followed by `+15 more in N files`, and the header counts 25 lines in 6 files

#### Scenario: Edited files first
- **WHEN** 2 lines in an edited file and 15 lines in other files mention the old name
- **THEN** the 2 lines from the edited file are the first lines of the list, then 8 lines from the other files, then `+7 more in N files`

#### Scenario: Edited places are not listed
- **WHEN** every match of the old name is an edit of the rename
- **THEN** no `text mentions` line is printed

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** the same list is printed and no file is written

## REMOVED Requirements

### Requirement: Edit validation
**Reason**: It accepted file renames inside a rename edit; the hook `fileRenames` only served Java (a class rename that renames its file) and is removed with Python and Java support, by the owner's decision on 2026-12-05.
**Migration**: See "Edit validation (TS)": every resource operation is refused.

### Requirement: Sync after write
**Reason**: Its part and scenario for a renamed file are gone: the hook `fileRenames` only served Java (a class rename that renames its file) and is removed with Python and Java support, by the owner's decision on 2026-12-05.
**Migration**: See "Sync after write (TS)".

### Requirement: Output format
**Reason**: Its `file <old path> → <new path>` line and scenario are gone: the hook `fileRenames` only served Java (a class rename that renames its file) and is removed with Python and Java support, by the owner's decision on 2026-12-05.
**Migration**: See "Output format (TS)".

## ADDED Requirements

### Requirement: Edit validation (TS)
The tool SHALL accept `changes` and `documentChanges` with text edits. When an edit has a non-empty `documentChanges`, the tool SHALL use only them and ignore `changes` (the LSP rule). An edit that covers several uses at once (one wide edit for several uses in a file) SHALL be split into one edit per use when its only change is the old name to the new name at whole-identifier places; any other edit SHALL still have to replace exactly the old name. The tool SHALL refuse the whole rename, with a clear message and no write, when the edit holds a resource operation (create, rename or delete of a file), a file outside the workspace root, or a file under `node_modules`, `.git` or another ignored directory, or when edits of one file overlap.

#### Scenario: Resource operation
- **WHEN** the server answers with a file create or a file rename
- **THEN** the result is an error naming the operation and no file changes

#### Scenario: Wide edit
- **WHEN** the server sends one edit from the import of `Base` to its use 2 lines below, whose new text differs only in `Base` → `Root` at those two places
- **THEN** the rename applies two edits, and the output lists both positions

#### Scenario: Edit outside the root
- **WHEN** an edit targets a file outside the workspace root or under `node_modules`
- **THEN** the result is an error naming the path and no file changes

### Requirement: Sync after write (TS)
After a write, the tool SHALL sync every written file through the document store, so the server gets a `didChange` with a higher version.

#### Scenario: Follow-up call
- **WHEN** `lsp_references` or `lsp_diagnostics` is called after a rename
- **THEN** it sees the new name and a clean project

### Requirement: Output format (TS)
The output SHALL start with `Renamed <old> → <new>: N edit(s) in M file(s) (applied)`, or with `Would rename <old> → <new>: N edit(s) in M file(s) (dry run, nothing written)` when `dryRun` is true. It SHALL be followed by one line per file, in path order: `<path>: <line>:<col>, <line>:<col>`, with 1-based positions in the text before the rename and paths relative to the root. At most 30 files and 8 positions per file SHALL be listed; every cut SHALL say how many are left. Edits whose new text is more than `newName` SHALL be listed in one `(old name kept at ...)` line. `dryRun` SHALL write nothing and touch no file.

#### Scenario: Applied
- **WHEN** a rename is applied
- **THEN** the first line ends with `(applied)` and the list matches the files changed

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** the first line starts with `Would rename`, the list is the same as for a real run, and no file or its mtime changes
