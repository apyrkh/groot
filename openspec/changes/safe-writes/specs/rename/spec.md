# Spec Delta

## MODIFIED Requirements

### Requirement: Text mentions not renamed
After the edit is planned, `lsp_rename` (applied or `dryRun`) SHALL scan the source files that the provider claims, outside its ignored directories and up to the 8 MB file size limit of `groot grep`, for the old name as a whole word, and SHALL list each line that holds a match at a place the rename does not edit. The scan SHALL be a plain text scan with no new dependency and SHALL use the same whole-word rule as the dependents step. It SHALL run on the text before the write and SHALL be language-neutral: the tool SHALL NOT classify the mentions. The list SHALL come after the `(old name kept ...)` line and before the notes, as a header line `text mentions not renamed (N lines in M files):` and then one line per mention, `<path>:<line>: <source line>`; lines in files that the rename also edits SHALL come first, then lines in other files, each group in path then line order; the source line trimmed and cut at 100 characters with `…`, with the cut window keeping the first match of the name in view. At most 10 mention lines SHALL be shown; a cut SHALL say `+N more in M files`. Nothing SHALL be printed when there is no mention. A file over the limit SHALL be named in a note, `(not scanned for text mentions, over 8 MB: <files>)`. A cancelled call SHALL NOT change the rename result; for a file that cannot be read see "Files that cannot be read".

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

## ADDED Requirements

### Requirement: Large files count as uses
When groot looks for the projects that use a name, it SHALL read files up to 8 MB. A larger file SHALL count as a file that may use the name, so its project is loaded and the language server decides.

#### Scenario: Use in a large file of another package
- **WHEN** only `packages/d/src/big.ts` (1.1 MB) of package d uses a function of package a, and `groot rename oldName newName packages/a/src/index.ts:2` runs
- **THEN** `big.ts` holds the new name too

### Requirement: Files that cannot be read
When a source file or a folder of the workspace exists but cannot be read, a real rename SHALL be refused before the write: `rename not started, nothing written: <n> file(s) could not be read and may use "<name>": <paths>` (at most 5 paths and a count), with the way on, `--dry-run`. A dry run SHALL show the edits and one note with the same paths. A file that was deleted meanwhile is not an unread file.

#### Scenario: No read permission
- **WHEN** a source file has no read permission and a real rename runs
- **THEN** nothing is written, stderr names the file, and the exit code is 1

#### Scenario: Dry run
- **WHEN** the same rename runs with `--dry-run`
- **THEN** the edits are listed, followed by a note that names the file

### Requirement: New name already in use
Before the write, a rename SHALL prove with the language server that every renamed place still means the renamed symbol, that no other place starts to mean it, and that no file that had the new name gets a new error at it. Otherwise, or when the server cannot answer, a real rename SHALL be refused. The error SHALL name the places (at most 5, with a count) and the way on: another name, or `--dry-run`.

#### Scenario: A parameter hides the new name
- **WHEN** `limit` is renamed to `max`, and `clamp(max: number)` returns `Math.min(max, limit)`
- **THEN** nothing is written, and stderr starts with `groot: rename not started, nothing written: "max" is already used here, and 1 place would change meaning:` and names the line of `Math.min`

#### Scenario: The new name takes over another use
- **WHEN** `a` is renamed to `fetch` in a file that calls the global `fetch`
- **THEN** nothing is written, and stderr names the line of that call

#### Scenario: Two declarations in one scope or type
- **WHEN** a constant, function, import, property or method is renamed to the name of another one in the same scope, type or base class of the workspace
- **THEN** nothing is written, and stderr names a line of the other one

#### Scenario: Another declaration that nothing uses
- **WHEN** `const p = 1; const q = 2; return p;` is in a function, and `p` is renamed to `q`
- **THEN** nothing is written, and stderr names the line of `q`

#### Scenario: The new name starts the old one
- **WHEN** `userId`, used in `{ userId }`, is renamed to `user`, and `user` is in a comment
- **THEN** the rename is applied

#### Scenario: The name in an unrelated place
- **WHEN** the new name is only used in another function, as a property of another object, in a string or in a comment
- **THEN** the rename is applied, with no note about it

#### Scenario: Kept old name in a re-export
- **WHEN** `a` is renamed to `b`, `export { a } from` keeps the old name, and `b` is in a comment
- **THEN** the rename is applied

#### Scenario: Dry run
- **WHEN** the rename of the first scenario runs with `--dry-run`
- **THEN** the edits are listed, with the note `("max" is already used here: 1 place would change meaning: <path>:<line>; without --dry-run this rename is refused)`

### Requirement: Time grows with the number of uses
The time to turn the server's edit into new file texts SHALL grow in line with the number of edits in a file, not with its square. The same holds for `mv`.

#### Scenario: 16,000 uses in one file
- **WHEN** a name with 16,000 uses in one file of 1.2 MB is renamed with `--dry-run`
- **THEN** the answer lists the edits, and the run takes a small part of the 32 s that 0.14.0 took
