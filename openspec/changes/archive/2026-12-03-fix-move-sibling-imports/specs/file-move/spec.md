## MODIFIED Requirements

### Requirement: Text mentions not updated
After the edit is planned, the tool SHALL scan the files the provider claims, with the scan rules of the `lsp_rename` mentions list (ignored directories, size limit, before the write, no new dependency, language-neutral). It SHALL look for the old module path as a whole word: the old parent folder name and the old file name without extension, joined by `/` or `.` (so `util/math`, `util.mathx`, `app.util.MathX`). When the file name without extension changes, it SHALL look for that name alone instead. When the server returned no edit and the name stays the same, it SHALL also look for the old name alone, as a whole word, in files under the old parent folder (that folder and its subfolders): an import path can skip the folder name only from inside it (`./math`, `../math`, `from .math import x`, a same-package class). A match inside an edit range SHALL be skipped. The list SHALL use the `lsp_rename` format and caps, with the header `text mentions not updated (N lines in M files):`. A file at the root (no parent folder in the root) SHALL use the name alone. Nothing SHALL be printed when there is no mention.

#### Scenario: Comment left
- **WHEN** `src/app.ts` has the comment `// see util/math for add` and `src/util/math.ts` is moved
- **THEN** the output ends with `text mentions not updated (1 line in 1 file):` and `src/app.ts:2: // see util/math for add`

#### Scenario: Importer outside the project
- **WHEN** a file outside the server's projects imports `../../src/utils/url` and the server returns no edit for it
- **THEN** that import line is listed as a text mention

#### Scenario: Pure move in Java
- **WHEN** `app/util/MathX.java` moves to `app/lib/MathX.java`, the server returns edits, and other files use `MathX.add(...)`
- **THEN** those uses are not listed (only `app.util.MathX` or `util/MathX` forms are searched)

#### Scenario: Sibling importers and no edit
- **WHEN** `src/util/math.ts` moves to `src/lib/math.ts`, the server answers `null`, and only `src/util/a.ts` (`./math`) and `src/util/sub/b.ts` (`../math`) import it
- **THEN** a real move writes nothing and its error lists both import lines; a dry run lists them as text mentions

#### Scenario: Name alone outside the old folder
- **WHEN** the server answers `null` for that move and `src/other/c.ts` has the word `math` but not `util/math`
- **THEN** that line is not listed and does not block the move
