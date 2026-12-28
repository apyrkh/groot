## MODIFIED Requirements

### Requirement: Text mentions not renamed
After the edit is planned, `rename` (applied or `dryRun`) SHALL scan the source files that the provider claims, outside its ignored directories and up to the 8 MB file size limit of `groot grep`, for the old name as a whole word, and SHALL list each line that holds a match at a place the rename does not edit. The scan SHALL be a plain text scan with no new dependency and SHALL use the same whole-word rule as the dependents step. It SHALL run on the text before the write and SHALL be language-neutral. A place that is a use of another symbol SHALL NOT be in this list (see "Uses of another symbol of the same name"); the tool SHALL NOT classify the mentions in any other way. The list SHALL come after the `(old name kept ...)` line and before the notes, as a header line `text mentions not renamed (N lines in M files):` and then one line per mention, `<path>:<line>: <source line>`; lines in files that the rename also edits SHALL come first, then lines in other files, each group in path then line order; the source line trimmed and cut at 100 characters with `…`, with the cut window keeping the first match of the name in view. At most 10 mention lines SHALL be shown; a cut SHALL say `+N more in M files`. Nothing SHALL be printed when there is no mention. A file over the limit SHALL be named in a note, `(not scanned for text mentions, over 8 MB: <files>)`. A cancelled call SHALL NOT change the rename result; for a file that cannot be read see "Files that cannot be read".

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

### Requirement: Uses of another symbol of the same name
For the places of the old name that a rename does not edit, up to 200, groot SHALL ask the server for the definition, on the text before the write. A place SHALL count as a use of another symbol only when the server gives a definition and none of them is a declaration of the renamed symbol. These places SHALL be one line after the text mentions: `(<n> uses of another "<old>" not renamed: <symbol>, …)`, with at most 3 symbols named. Every other place, also when the request fails or gives nothing, SHALL stay a text mention. The edits, the exit code and the refusals SHALL NOT change.

#### Scenario: A member of another type
- **WHEN** `Job` and `Task` both have a member `state`, 4 places use `Task.state`, and `Job.state` is renamed
- **THEN** the 4 places and the declaration are not in the text mentions, and the answer has `(5 uses of another "state" not renamed: Task.state)`

#### Scenario: The server gives no definition
- **WHEN** a place uses the old name on a value of type `any`
- **THEN** it stays in the text mentions
