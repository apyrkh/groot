## ADDED Requirements

### Requirement: tsgo move edits that keep the same path
The tsgo engine SHALL name as unrelated to a move (`EngineSetup.unrelatedMoveEdit`) an edit whose old and new texts, without one pair of surrounding quotes, are both relative paths (`.`, `..`, `./…`, `../…`), differ, are both folder-only forms or both not (a folder-only form ends with `/`, `.` or `..`: TS never resolves it to a file), and name the same path from the edited file's folder. tsgo adds such edits to `workspace/willRenameFiles`: it rewrites every relative import it cannot resolve into a shorter form, in any file. Other edits, and every edit of the other TS engines, SHALL NOT be named.

#### Scenario: Shorter form of the same path
- **WHEN** `node_modules/dep/internal/types.d.mts` gets `../../../node_modules/x/index.d.ts.mjs` → `../../x/index.d.ts.mjs`
- **THEN** the edit is named unrelated

#### Scenario: Import of the moved file
- **WHEN** `src/a.ts` gets `./math` → `./lib/math`
- **THEN** the edit is not named

#### Scenario: Folder-only form
- **WHEN** `src/x/index.ts` moves to `src/x.ts` and `src/a.ts` gets `./x/` → `./x`
- **THEN** the edit is not named (after the move `./x/` no longer resolves)

#### Scenario: Not a relative path
- **WHEN** an edit changes `@/x` to `./x`
- **THEN** the edit is not named
