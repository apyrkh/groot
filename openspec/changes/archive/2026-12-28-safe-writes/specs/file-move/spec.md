# Spec Delta

## ADDED Requirements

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
