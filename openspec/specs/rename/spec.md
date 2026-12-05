# rename Specification

## Purpose
`lsp_rename`: a safe, workspace-wide rename of one symbol, applied to disk.

## Requirements

### Requirement: Input
`lsp_rename` SHALL take the common position input (`file`, `line`, `symbol`, `column`), `newName` (required, not empty, no whitespace) and `dryRun` (default false). The symbol SHALL be resolved by the A2 rules. A `file` whose real path (symlinks resolved) is outside the workspace root SHALL be refused, also with `dryRun`, before any server is asked, with the one line `the file is outside the workspace root: <path>`, and nothing SHALL be written.

#### Scenario: Bad new name
- **WHEN** `newName` is empty or has whitespace
- **THEN** the result is the input error `bad new name: must not be empty or contain whitespace` and nothing is sent to the server

#### Scenario: Same name
- **WHEN** `newName` equals the current name
- **THEN** the result is an error saying the name is unchanged, and nothing is written

### Requirement: Rename check and edit request
The tool SHALL open the dependent projects of the symbol and wait for readiness before it asks for the edit, so cross-package uses are included. When the server supports `prepareRename`, the tool SHALL call it first, and a refusal SHALL give a clear "cannot rename here" error. When the server rejects `newName` or the rename, its message SHALL be returned as an error and nothing written. When files that use the name lie in projects that are not loaded (see read-tools "Dependents before references"), a real rename SHALL refuse with a one-line reason that names the files (at most 5, with a count) and writes nothing; a dry run SHALL go on and show the same `not searched:` lines. The reason SHALL start `rename not started, nothing written:` and SHALL name the way on with the flag: `use --dry-run for the edits known now and change the rest by hand`. In a process that stays alive (the MCP server), where a repeat loads more, it SHALL add the clause `repeat the command to load them (<N> more calls), or ` before that way; the clause SHALL be left out when the files cannot all stay open at once, and in a one-shot process. When the walk limit was hit, the capped note SHALL be shown too.

#### Scenario: Not renameable position
- **WHEN** the position is not a renameable symbol (a keyword, a string, whitespace)
- **THEN** the result is an error that starts with `cannot rename`, and no file changes

#### Scenario: Invalid new name
- **WHEN** the server refuses `newName`
- **THEN** the result is an error with the reason and no file changes

#### Scenario: Server still warming up
- **WHEN** readiness hit its cap and the call is not a dry run
- **THEN** nothing is written, and the result says that the server was still loading and names `--dry-run`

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

### Requirement: Cross-package rename
A rename of a symbol used in other packages of the workspace SHALL change every use in every package, including spec projects.

#### Scenario: Monorepo
- **WHEN** an exported function used in two packages (one with a spec file) is renamed
- **THEN** the declaration and all uses in all files are changed and no file keeps the old name

#### Scenario: From a use site
- **WHEN** the rename starts at a use of an imported symbol in another file
- **THEN** the declaration and every use are renamed, with no `old as new` alias added

#### Scenario: Named re-export
- **WHEN** a renamed symbol is re-exported by name (`export { x } from`)
- **THEN** the code stays valid and the output has an `(old name kept at <path>:<line>:<col> ...)` line for that place

#### Scenario: Private name
- **WHEN** the old name is a private name `#x` and `newName` has no `#`
- **THEN** the result is an input error and nothing is written

#### Scenario: Shorthand property and aliased import
- **WHEN** a local used in a shorthand property `{ x }` is renamed, or the local name of an aliased import `a as b`
- **THEN** the code stays valid: `{ x: y }`, and only the local alias is renamed

### Requirement: Pre-write guard
Every file in the edit SHALL be synced through the document store. New texts SHALL be computed in memory from the synced snapshot (UTF-16 positions, edits applied from the end). Just before writing, the tool SHALL compare each file on disk with its snapshot (mtime, size and content). On any difference, the whole rename SHALL be aborted with nothing written and a message that names the file. The write phase SHALL NOT be cancellable: a cancel before it writes nothing, and a cancel during it lets all files finish, then the answer says the rename was applied and lists the files, and one warning line with the files is logged to stderr.

#### Scenario: Not UTF-8, read-only or hard-linked
- **WHEN** a touched file is not valid UTF-8, has no owner write bit, or has more than one hard link
- **THEN** the rename is refused with that file named and nothing is written

#### Scenario: Concurrent edit
- **WHEN** a touched file is changed on disk after the edit was computed and before the write
- **THEN** no file is written, the result is an error naming the changed file, and every file keeps its content

### Requirement: Atomic write and rollback
Each file SHALL be written to a temp file in its own directory (for a renamed file, the directory of its new path) and renamed over the original or onto the new path, keeping its file mode. A renamed file's old path SHALL be removed only after every file is in place. The BOM and the line endings of the original SHALL be kept. If any step fails, the files already replaced SHALL be restored to their old content, a new path SHALL be removed, an old path SHALL be restored, and the temp files removed. If a restore is impossible, the message SHALL name that file.

#### Scenario: Write failure
- **WHEN** the replace of the second file fails
- **THEN** the first file is restored, no temp file is left, and the result is an error; an OS error text in it names the file it was meant for, never the temp file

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

### Requirement: Text mentions not renamed
After the edit is planned, `lsp_rename` (applied or `dryRun`) SHALL scan the source files that the provider claims, outside its ignored directories and up to the 1 MB file size limit, for the old name as a whole word, and SHALL list each line that holds a match at a place the rename does not edit. The scan SHALL be a plain text scan with no new dependency and SHALL use the same whole-word rule as the dependents step. It SHALL run on the text before the write and SHALL be language-neutral: the tool SHALL NOT classify the mentions. The list SHALL come after the `(old name kept ...)` line and before the notes, as a header line `text mentions not renamed (N lines in M files):` and then one line per mention, `<path>:<line>: <source line>`; lines in files that the rename also edits SHALL come first, then lines in other files, each group in path then line order; the source line trimmed and cut at 100 characters with `…`, with the cut window keeping the first match of the name in view. At most 10 mention lines SHALL be shown; a cut SHALL say `+N more in M files`. Nothing SHALL be printed when there is no mention. A cancelled call or an unreadable file SHALL NOT change the rename result.

#### Scenario: Comment and test title left
- **WHEN** a rename leaves the old name in a comment and in a test title
- **THEN** the output ends its edit lines with `text mentions not renamed (2 lines in 2 files):` and the two `<path>:<line>: <text>` lines, and the files are unchanged at those places

#### Scenario: Untyped call
- **WHEN** a Python rename cannot link `ctx.invoke(...)` on an untyped value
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

### Requirement: Text mentions in files no server reads
`lsp_rename` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the old name, scanned on the text before the write, with the wording `(also <N> text mentions in <M> <exts> files, not checked, not renamed)`, after the `text mentions not renamed` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them.

#### Scenario: Dry run in an Astro project
- **WHEN** `groot rename formatDate formatDay --dry-run` runs and 3 lines of 2 `.astro` files name `formatDate`
- **THEN** the output lists the TS edits and ends with `(also 3 text mentions in 2 .astro files, not checked, not renamed)`
