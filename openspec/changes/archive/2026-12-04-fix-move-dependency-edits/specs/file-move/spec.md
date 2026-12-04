## ADDED Requirements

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
