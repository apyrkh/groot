## REMOVED Requirements

### Requirement: Support check
**Reason**: Its engine refusal hook (`checkFileMove`) and its scenarios served only the Python and Java servers. Python and Java support is removed by the owner's decision on 2026-12-05, and the hook with them.
**Migration**: See "Support check (TS)".

### Requirement: Sync after the move
**Reason**: Its scenario "Move back on jdtls" was about Java. Python and Java support is removed by the owner's decision on 2026-12-05.
**Migration**: See "Sync after the move (TS)".

### Requirement: Text mentions not updated
**Reason**: Its Python and Java examples and the scenario "Pure move in Java" are gone with those languages. Python and Java support is removed by the owner's decision on 2026-12-05.
**Migration**: See "Text mentions not updated (TS)".

### Requirement: Python move to another folder is right or refused with the real reason
**Reason**: Python and Java support is removed by the owner's decision on 2026-12-05.
**Migration**: None. The code is in git history and the tag `v0.7.0`.

## ADDED Requirements

### Requirement: Support check (TS)
The tool SHALL use the server only when it declared `workspace/willRenameFiles` support in its capabilities. Otherwise it SHALL return a one-line error that names the engine, says that it cannot update imports for a file move, and advises to move the file by hand and run `groot check` on the importers; nothing SHALL be written. The tool itself SHALL hold no language rules for this.

#### Scenario: Server without support
- **WHEN** the server of the root has no `willRenameFiles` capability
- **THEN** the result is an error that names the engine and says the move is not supported, and no file changes

### Requirement: Sync after the move (TS)
After a real move, the server SHALL hear of it: the old path closed, a `workspace/didChangeWatchedFiles` with the old path deleted, the new path created and every edited file changed (as a client file watcher would send), a `workspace/didRenameFiles` when the server declared it, the new path opened, and every edited file synced (`didChange`). A failure in this step SHALL NOT undo the write: the answer SHALL say the move was applied and add one note to run `groot check`, and one warning line SHALL be logged to stderr.

#### Scenario: Follow-up call
- **WHEN** `groot check` runs on an importer after a move
- **THEN** it reports no "cannot find module" error for the moved file

### Requirement: Text mentions not updated (TS)
After the edit is planned, the tool SHALL scan the files the provider claims, with the scan rules of the `lsp_rename` mentions list (ignored directories, size limit, before the write, no new dependency, language-neutral). It SHALL look for the old module path as a whole word: the old parent folder name and the old file name without extension, joined by `/` or `.` (so `util/math`, `util.mathx`). When the file name without extension changes, it SHALL look for that name alone instead. When the server returned no edit and the name stays the same, it SHALL also look for the old name alone, as a whole word, in files under the old parent folder (that folder and its subfolders): an import path can skip the folder name only from inside it (`./math`, `../math`). A match inside an edit range SHALL be skipped. The list SHALL use the `lsp_rename` format and caps, with the header `text mentions not updated (N lines in M files):`. A file at the root (no parent folder in the root) SHALL use the name alone. Nothing SHALL be printed when there is no mention.

#### Scenario: Comment left
- **WHEN** `src/app.ts` has the comment `// see util/math for add` and `src/util/math.ts` is moved
- **THEN** the output ends with `text mentions not updated (1 line in 1 file):` and `src/app.ts:2: // see util/math for add`

#### Scenario: Importer outside the project
- **WHEN** a file outside the server's projects imports `../../src/utils/url` and the server returns no edit for it
- **THEN** that import line is listed as a text mention

#### Scenario: Sibling importers and no edit
- **WHEN** `src/util/math.ts` moves to `src/lib/math.ts`, the server answers `null`, and only `src/util/a.ts` (`./math`) and `src/util/sub/b.ts` (`../math`) import it
- **THEN** a real move writes nothing and its error lists both import lines; a dry run lists them as text mentions

#### Scenario: Name alone outside the old folder
- **WHEN** the server answers `null` for that move and `src/other/c.ts` has the word `math` but not `util/math`
- **THEN** that line is not listed and does not block the move
