# file-move Specification

## Purpose
`lsp_move_file`: move or rename one source file and update every import the language server knows of, applied to disk with the same safety rules as `lsp_rename`.

## Requirements

### Requirement: Input
`lsp_move_file` SHALL take `file` (the file to move, absolute or relative to the root), `newPath` (its new path, absolute or relative to the root) and `dryRun` (default false). Before anything is sent to the server, the tool SHALL refuse with an input error and no write when:
- `file` is not an existing file, or is a folder (folder moves are not supported);
- `file` is a symbolic link (the write would move its target);
- a folder of `newPath` is an existing file;
- the real folder of `file` is outside the workspace root (`the source is outside the workspace root: <path>`), `newPath` is outside it (`the target is outside the workspace root: <path>`), or either is under `.git` or an ignored directory of the provider;
- `newPath` equals `file`, or already exists;
- the provider of `file` does not claim `newPath` (the new name keeps a source extension of the same language);
- the move changes only the letter case of an existing path (the same two-step advice as `lsp_rename`).

#### Scenario: Folder
- **WHEN** `file` is a folder
- **THEN** the result is an error that says only files can be moved, and nothing is written

#### Scenario: Target exists
- **WHEN** `newPath` already exists
- **THEN** the result is an error naming `newPath`, and nothing is written

#### Scenario: Other language
- **WHEN** `file` is `src/a.ts` and `newPath` is `src/a.py`
- **THEN** the result is an input error, and nothing is sent to the server

### Requirement: Edit request and checks
The tool SHALL open the dependent projects of the file and wait for readiness the same way `lsp_rename` does, using the old file name without extension as the name to look for. It SHALL repeat that step in the same call while the last round opened files and projects are still unloaded (more than 12 projects), so a normal move needs one call; it SHALL stop when no round opens a file or the open-file limit is reached. Files in projects that are still not loaded then SHALL make a real move refuse and a `dryRun` list them as `not searched:`, as in `lsp_rename`. It SHALL then send `workspace/willRenameFiles` with the one old and new URI. A `null` answer or an edit with no text edits SHALL mean "no import to update"; but when a real move gets no edit while the text mentions scan finds lines outside the moved file that still name the old path, the tool SHALL write nothing and return an error that says the server may not be up to date and lists those lines (a `dryRun` shows them as usual). The edit SHALL pass the same checks as an `lsp_rename` edit (root, ignored directories, overlaps, `documentChanges` wins over `changes`), and any file operation in it (create, rename, delete) SHALL refuse the whole move. Text edits of the moved file MAY name its old or its new path; both SHALL apply to its content. Unlike `lsp_rename`, an edit SHALL NOT have to replace one identifier: import paths change in many forms.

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
- **WHEN** 19 projects use the file name and a real move is called once
- **THEN** all 19 are loaded in that call and the file is moved, with no `not started` error

#### Scenario: Too many projects to keep loaded
- **WHEN** more projects use the name than the open-file limit allows
- **THEN** a real move refuses with the `not started` error and says that repeating does not help

### Requirement: Write order and rollback
A real move SHALL create the missing folders of `newPath` and announce them to the server (`workspace/didChangeWatchedFiles`, created) before it asks for the edit, since some servers compute the edit only for a folder they know. Then it SHALL write in this order: check every file against its snapshot (the pre-write guard of `lsp_rename`, the moved file included); write each edited file and the moved file (at `newPath`, with its edits) atomically; remove the old path last. If any step fails, or the move is refused after the folders were made, the files already replaced SHALL be restored, `newPath` and the folders the tool created SHALL be removed (and announced as deleted), the old path SHALL keep its content, and the result SHALL be an error that names the failing file. The old folder SHALL stay, even when it becomes empty. The write phase SHALL NOT be cancellable, as in `lsp_rename`. BOM, line endings and file mode SHALL be kept.

#### Scenario: Concurrent edit
- **WHEN** an importer changes on disk after the edit was computed and before the write
- **THEN** no file is written, the moved file is still at its old path, and the result names the changed file

#### Scenario: Write failure
- **WHEN** the replace of an importer fails after the first importer was written
- **THEN** the first importer has its old content, `newPath` and any new folder do not exist, the old file is unchanged, and the result is an error

### Requirement: Output format
The output SHALL start with `Moved <old> → <new>: N edit(s) in M file(s) (applied)`, or `Would move <old> → <new>: N edit(s) in M file(s) (dry run, nothing written)` for `dryRun`, with paths relative to the root. One line per edited file SHALL follow, in path order: `<path>: <line>:<col>, ...` with 1-based positions in the text before the move (the old path for the moved file). The caps of `lsp_rename` SHALL apply (30 files, 8 positions per file, each cut says how many are left). With 0 edits, the first line SHALL end in `0 edits (applied)` (or the dry run state) and no file lines follow. The text mentions list and the notes SHALL come last. `dryRun` SHALL write nothing and touch no file. Golden tests SHALL lock the format.

#### Scenario: Applied
- **WHEN** a move with 3 edits in 3 files is applied
- **THEN** the output is
  ```
  Moved src/util/math.ts → src/lib/sum.ts: 3 edits in 3 files (applied)
  src/app.ts: 1:22
  src/deep/x.ts: 1:22
  src/index.ts: 1:16
  ```

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** the first line starts with `Would move`, the file lines are the same as for a real run, and no file, folder or mtime changes

### Requirement: Error texts name a move
Errors of `lsp_move_file` SHALL speak of a move, a file or the old path, and SHALL NOT say "rename" or "symbol". This covers the shared edit checks and the write step.

#### Scenario: Edit in a protected folder
- **WHEN** the server's edit changes a file under `node_modules`
- **THEN** the error is `move refused: the file is used in <path> (under node_modules); groot does not edit that`

#### Scenario: Target appears during the write
- **WHEN** the target path is created by someone else before the write
- **THEN** the error starts with `move refused, nothing written:` and does not contain the word `rename`

### Requirement: Edits unrelated to the move
The engine MAY name text edits it is known to add to a move answer that are not part of the move (`EngineSetup.unrelatedMoveEdit`). The tool SHALL ask it for every edit outside the moved file, with the real path of the edited file and the text the edit replaces, before the path checks. It SHALL NOT apply an edit the engine names, wherever the file is, and SHALL add the note `(N edit(s) in M file(s) not applied: the server also rewrote paths that do not name the moved file)` after the other output, in a real move and in a dry run. A file whose edits are all named SHALL NOT be checked, listed or written. Every edit the engine does not name SHALL pass the checks of "Edit request and checks" as before, so an edit under `node_modules` that the engine does not name still refuses the whole move. Edit paths are real paths, so a workspace package linked into `node_modules` is edited at its real path inside the workspace. An engine without the hook SHALL behave as before. `lsp_rename` SHALL NOT use this rule.

#### Scenario: Unrelated edit in a dependency
- **WHEN** with tsgo, `src/math.ts` moves to `src/lib/math.ts`, two files import it, and a dependency's `node_modules/dep/internal/types.d.mts` has `import("../../../node_modules/undici-types/index.d.ts.mjs")`, which does not resolve
- **THEN** the file is moved, both importers are updated, the dependency file is unchanged, and the output is
  ```
  Moved src/math.ts → src/lib/math.ts: 2 edits in 2 files (applied)
  src/index.ts: 1:22
  src/other.ts: 1:28
  (2 edits in 2 files not applied: the server also rewrote paths that do not name the moved file)
  ```
  (the second dropped edit is `../src/missing.js` → `./missing.js` in a project file)

#### Scenario: Dry run
- **WHEN** the same move is a dry run
- **THEN** the output starts with `Would move`, has the same note, and nothing is written

#### Scenario: A dependency imports the moved file
- **WHEN** a file under `node_modules` imports `src/math.ts` by a relative path and the server edits that import
- **THEN** the move is refused with `move refused: the file is used in <path> (under node_modules); groot does not edit that`, and nothing is written

#### Scenario: Linked workspace package
- **WHEN** `node_modules/linked` is a link to `packages/linked` and the server edits `node_modules/linked/y.ts`
- **THEN** `packages/linked/y.ts` is edited and listed under that path

#### Scenario: ts-ls
- **WHEN** the move of the first scenario runs with ts-ls
- **THEN** the output has no such note and the same two importer edits

### Requirement: Text mentions in files no server reads
`lsp_move_file` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the pattern of "Text mentions not updated" (the old module path; on a pure move also the old name alone in files inside the old folder, as the search after a move with no edits does, since no server edits these files), scanned before the write, with the wording `(also <N> text mentions in <M> <exts> files, not checked, not updated)`, after the `text mentions not updated` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them.

#### Scenario: Importers in Astro files
- **WHEN** `src/lib/date.ts` is imported by 2 TS files and 2 `.astro` files, and `groot mv src/lib/date.ts src/util/date.ts --dry-run` runs
- **THEN** the 2 TS importers are listed as edits and the output ends with `(also 2 text mentions in 2 .astro files, not checked, not updated)`

#### Scenario: A sibling Vue file
- **WHEN** `src/store.ts` is imported as `./store` by `src/App.vue`, and `groot mv src/store.ts src/lib/store.ts` runs
- **THEN** the output ends with `(also 1 text mention in 1 .vue file, not checked, not updated)` and `src/App.vue` is not edited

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

### Requirement: Relative paths in strings
After the edit is planned, `mv` SHALL also look for strings that start with `./` or `../` (`"."` and `".."` only as the argument of a mock or `require` call) and lead to the moved file from the file they are in, by the module path rules of the language. Each line with such a string that the edit does not change SHALL be in the list `text mentions not updated`, once. groot SHALL NOT edit it.

#### Scenario: Mock of the moved file
- **WHEN** `src/util/math.test.ts` imports `./math` and has `vi.mock("./math")`, `jest.mock("./math.js")` and `require.resolve("./math")`, and `src/util/math.ts` moves to `src/lib/math.ts`
- **THEN** the import is updated, and the output lists the three other lines under `text mentions not updated (3 lines in 1 file):`

#### Scenario: Index file
- **WHEN** `src/util/index.ts` moves to `src/lib/index.ts` and `src/app.test.ts` has `vi.mock("./util")`
- **THEN** the output lists that line

#### Scenario: Index file of the same folder
- **WHEN** `src/lib/index.ts` moves and `src/lib/a.test.ts` has `vi.mock(".")` and `"a.b".split(".")`
- **THEN** the output lists the first line only

#### Scenario: Types beside the moved file
- **WHEN** `src/math.js` moves, `src/math.d.ts` is beside it, and `src/u.test.ts` has `vi.mock("./math.js")`
- **THEN** the output lists that line

#### Scenario: Same string for another file
- **WHEN** `src/other/x.test.ts` has `vi.mock("./math")` for its own neighbour `src/other/math.ts`, and `src/util/math.ts` moves
- **THEN** that line is not listed

### Requirement: Relative paths in the moved file
When a move changes the folder, `mv` SHALL list the same way each line of the moved file with a `./` or `../` string that led to a source file from the old folder and that the edit does not change.

#### Scenario: Mock in the moved test file
- **WHEN** `src/util/math.test.ts` with `vi.mock("./dep")` moves to `src/lib/math.test.ts`
- **THEN** the output lists that line, with the new path of the file

### Requirement: Unread files stop a move
`mv` SHALL follow the rules of `rename` for large files and for files that cannot be read, with `move` in the texts: a real move is refused, a dry run adds a note.

#### Scenario: No read permission
- **WHEN** a source file has no read permission and a real `mv` runs
- **THEN** nothing is written, stderr starts with `groot: move not started, nothing written:` and names the file

### Requirement: Imports in a build folder with source
`mv` SHALL follow the rule of rename "Source in a build folder is edited" for the files whose imports it updates and for the file it moves. A target path under a build folder SHALL still be refused.

#### Scenario: Importer in a source folder named build
- **WHEN** `src/build/plan.ts` counts as source and imports `../base`, and `src/base.ts` moves to `src/lib/base.ts`
- **THEN** the import becomes `../lib/base`

### Requirement: Importers that do not name the file
`mv` SHALL load the projects whose files name the moved module in any way of read-tools "Names of a module": by its package name or a subpath of `exports`, by a `paths` key of a tsconfig, or by its folder for an index file. A project that is found and cannot be loaded SHALL refuse the move, as one that names the file does.

#### Scenario: Import by a paths key
- **WHEN** a tsconfig maps `@org/kit` to `libs/ui/src/index.ts`, an app that is not loaded imports `@org/kit`, and `groot mv` renames that file
- **THEN** the import in the app is updated, on both engines

#### Scenario: Import by package name
- **WHEN** `exports` of `@m/a` maps `./kit` to `./src/button.ts`, another package imports `@m/a/kit`, and `groot mv` renames `button.ts`
- **THEN** that import is updated, on both engines

### Requirement: Lines of config files that name the file
`mv` SHALL list, first in `text mentions not updated`, each line that names the moved file and that the edit does not change: in the `package.json` of a folder above it, and in every `tsconfig*.json` and `jsconfig*.json` of a project folder. A line names it when a string in it, from the folder of the config or from its `baseUrl`, is the path of the file, with or without its extension. groot SHALL NOT edit these lines.

#### Scenario: Entry of a package
- **WHEN** `packages/a/package.json` has `"main": "./src/cli.ts"` on line 3, a tsconfig maps `@a` to that file in `paths`, and `groot mv` renames `cli.ts`
- **THEN** both lines are in the list, applied or with `--dry-run`, and both files are unchanged
