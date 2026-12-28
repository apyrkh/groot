## MODIFIED Requirements

### Requirement: Input
`mv` SHALL take `file` (the file to move, absolute or relative to the root), `newPath` (its new path, absolute or relative to the root; in the shell, an existing folder or a path that ends in `/` means the same file name in that folder) and `dryRun` (default false). Before anything is sent to the server, the tool SHALL refuse with an input error and no write when:
- `file` is not an existing file, or is a folder (folder moves are not supported);
- `file` is a symbolic link (the write would move its target);
- a folder of `newPath` is an existing file;
- the real folder of `file` is outside the workspace root (`the source is outside the workspace root: <path>`), `newPath` is outside it (`the target is outside the workspace root: <path>`), or either is under `.git` or an ignored directory of the provider;
- `newPath` equals `file`, or already exists;
- the provider of `file` does not claim `newPath` (the new name keeps a source extension of the same language);
- the move changes only the letter case of an existing path (the same two-step advice as `rename`).

#### Scenario: Folder
- **WHEN** `file` is a folder
- **THEN** the result is an error that says only files can be moved, and nothing is written

#### Scenario: Target exists
- **WHEN** `newPath` already exists
- **THEN** the result is an error naming `newPath`, and nothing is written

#### Scenario: Other language
- **WHEN** `file` is `src/a.ts` and `newPath` is `src/a.py`
- **THEN** the result is an input error, and nothing is sent to the server

#### Scenario: A folder as the target
- **WHEN** `groot mv src/x.ts src/sim/` or `groot mv src/x.ts src/sim` runs and `src/sim` is a folder
- **THEN** the file moves to `src/sim/x.ts`

### Requirement: Edits unrelated to the move
The engine MAY name text edits it is known to add to a move answer that are not part of the move (`EngineSetup.unrelatedMoveEdit`). The tool SHALL ask it for every edit outside the moved file, with the real path of the edited file and the text the edit replaces, before the path checks. It SHALL NOT apply an edit the engine names, wherever the file is, and SHALL NOT mention it: the path means the same with and without the edit. A file whose edits are all named SHALL NOT be checked, listed or written. Every edit the engine does not name SHALL pass the checks of "Edit request and checks" as before, so an edit under `node_modules` that the engine does not name still refuses the whole move. Edit paths are real paths, so a workspace package linked into `node_modules` is edited at its real path inside the workspace. An engine without the hook SHALL behave as before. `rename` SHALL NOT use this rule.

#### Scenario: Unrelated edit in a dependency
- **WHEN** with tsgo, `src/math.ts` moves to `src/lib/math.ts`, two files import it, and a dependency's `node_modules/dep/internal/types.d.mts` has `import("../../../node_modules/undici-types/index.d.ts.mjs")`, which does not resolve
- **THEN** the file is moved, both importers are updated, the dependency file is unchanged, and the output is
  ```
  Moved src/math.ts → src/lib/math.ts: 2 edits in 2 files (applied)
  src/index.ts: 1:22
  src/other.ts: 1:28
  ```

#### Scenario: Dry run
- **WHEN** the same move is a dry run
- **THEN** the output starts with `Would move`, has the same lines, and nothing is written

#### Scenario: A dependency imports the moved file
- **WHEN** a file under `node_modules` imports `src/math.ts` by a relative path and the server edits that import
- **THEN** the move is refused with `move refused: the file is used in <path> (under node_modules); groot does not edit that`, and nothing is written

#### Scenario: Linked workspace package
- **WHEN** `node_modules/linked` is a link to `packages/linked` and the server edits `node_modules/linked/y.ts`
- **THEN** `packages/linked/y.ts` is edited and listed under that path

#### Scenario: ts-ls
- **WHEN** the move of the first scenario runs with ts-ls
- **THEN** the output is the same

### Requirement: Text mentions in files no server reads
`mv` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the pattern of "Text mentions not updated" (the old module path; on a pure move also the old name alone in files inside the old folder, as the search after a move with no edits does, since no server edits these files), scanned before the write, with `, not updated` after `not checked`, after the `text mentions not updated` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them.

#### Scenario: Importers in Astro files
- **WHEN** `src/lib/date.ts` is imported by 2 TS files and 2 `.astro` files, and `groot mv src/lib/date.ts src/util/date.ts --dry-run` runs
- **THEN** the 2 TS importers are listed as edits and the output ends with `(also 2 text mentions in <file>, <file>, not checked, not updated)`

#### Scenario: A sibling Vue file
- **WHEN** `src/store.ts` is imported as `./store` by `src/App.vue`, and `groot mv src/store.ts src/lib/store.ts` runs
- **THEN** the output ends with `(also 1 text mention in src/App.vue, not checked, not updated)` and `src/App.vue` is not edited

### Requirement: Text mentions not updated (TS)
After the edit is planned, the tool SHALL scan the files the provider claims, with the scan rules of the `rename` mentions list (ignored directories, size limit, before the write, no new dependency, language-neutral). It SHALL list a line with text that can be a path to the file, with or without a source extension, and that ends there: the old parent folder and the old name joined by `/` (`util/math`), or a name with a `/` that a package or a config gives the file by a pattern (`@app/core/math`; none when a config line names the file, which is listed). When the name changes, or the file is at the root, also the old name after `./`, `../` or an alias (`@/math`, `$lib/math`), and the name with its extension (`math.ts`, `/math.ts`). The plain word, a member (`util.math`) and a path through another folder (`/api/math`) SHALL NOT be listed. When the server returned no edit and the name stays the same, `./math` and `../math` in files under the old parent folder count too. A string that is a relative path to another existing file SHALL NOT be listed. A match inside an edit range SHALL be skipped. The list SHALL use the `rename` format and caps, with the header `text mentions not updated (N lines in M files):`. Nothing SHALL be printed when there is no mention.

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

#### Scenario: A file with a common name
- **WHEN** `src/state/inbox.ts` is renamed to `src/state/mail.ts`, and other files have a variable `inbox`, the string `"inbox"`, the route `"/inbox"`, `"./inbox"` for their own neighbour, and a comment `see state/inbox.ts`
- **THEN** only the comment is listed

### Requirement: Relative paths in strings
After the edit is planned, `mv` SHALL also look for strings that start with `./` or `../` (`"."` and `".."` only as the argument of a mock or `require` call) and lead to the moved file from the file they are in, by the module path rules of the language; a query or a hash (`./main.tsx?page=1`) is not a part of the path. Each line with such a string that the edit does not change SHALL be in the list `text mentions not updated`, once. groot SHALL NOT edit it. A string that leads to the file at its new path too SHALL NOT be listed.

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

#### Scenario: Import with a query
- **WHEN** `src/app.ts` has ``import(`./main.tsx?page=${x}`)`` and `src/main.tsx` moves to `src/ui/main.tsx`
- **THEN** the output lists that line

### Requirement: Relative paths in the moved file
When a move changes the folder, `mv` SHALL list the same way each line of the moved file with a `./` or `../` string that led to a file of any kind, or to a folder by more than dots, from the old folder, no longer leads there from the new one, and is not changed by the edit.

#### Scenario: Mock in the moved test file
- **WHEN** `src/util/math.test.ts` with `vi.mock("./dep")` moves to `src/lib/math.test.ts`
- **THEN** the output lists that line, with the new path of the file

#### Scenario: Stylesheet beside the moved file
- **WHEN** `src/ui/chart.ts` with `new URL("./chart.css", import.meta.url)` moves to `src/sim/chart.ts`
- **THEN** the output lists that line

#### Scenario: A folder of the same depth
- **WHEN** `src/a/x.ts` with `import { d } from "../dep/dep"` moves to `src/b/x.ts`
- **THEN** that line is not listed
