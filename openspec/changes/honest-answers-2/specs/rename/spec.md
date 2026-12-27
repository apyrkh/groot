# Spec Delta

## ADDED Requirements

### Requirement: Symbol exported under another name
A rename of a symbol that is exported under another name SHALL change the symbol and keep the other name. Uses of the other name in other projects are no uses of the old name: they SHALL NOT be changed, and SHALL NOT refuse the rename.

#### Scenario: Renamed export
- **WHEN** `a` has `export { innerName as publicName }`, `b` uses `publicName`, and `groot rename innerName inner` runs
- **THEN** the declaration and `export { inner as publicName }` are written, `b` is unchanged, and all packages compile

#### Scenario: Default export
- **WHEN** `export default function makeWidget` is imported in `b` as `build`, and `groot rename makeWidget make` runs
- **THEN** only the declaration changes, and all packages compile

### Requirement: Source in a build folder is edited
A file that counts as source (see ts-provider "Source in build folders") SHALL be edited like any other source file. A file under a build folder that does not count as source SHALL still refuse the rename.

#### Scenario: Use in a source folder named build
- **WHEN** `src/build/plan.ts` is tracked by git and included by the tsconfig, and uses `base`
- **THEN** `groot rename base root` changes it too

#### Scenario: Committed output
- **WHEN** the server's edit holds a file in a committed `dist` that is the `outDir`
- **THEN** the rename is refused and names the file
