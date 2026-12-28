# Spec Delta

## ADDED Requirements

### Requirement: No install of types
No engine SHALL install type packages: groot SHALL turn off the automatic type acquisition of tsgo, typescript-language-server and vtsls. No command SHALL start `npm` or use the network.

#### Scenario: Test file whose types are not installed
- **WHEN** a test file outside `tsconfig.json` imports `bun:test`, no types are installed, and `refs`, `rename`, `check`, `outline` or `def` runs, on tsgo or typescript-language-server
- **THEN** no `npm` process is started, and the same command gives the same answer each time

### Requirement: Types of files outside every loaded config
Before the server opens a file that its nearest `tsconfig.json` or `jsconfig.json` leaves out (also through `references`), groot SHALL give the server the types of that file. Nothing SHALL be written to the disk.
- **A test config owns the file** (see diagnostics "Test files owned by a test config"): the server SHALL read the file in the project of that config, with its types, options and `paths`.
- **No config owns the file:** the installed types of Node and Bun, and for a test file also those of Jest, Mocha, Jasmine and the Vitest globals, SHALL be known in it. They are looked up from the nearest folder with a `package.json`, as the file's own imports are.
- Types that are not installed SHALL be skipped with no error in the answer.

#### Scenario: Unlinked test config
- **WHEN** `tsconfig.test.json` holds the types of a runner and owns `src/model.test.ts`, which `tsconfig.json` excludes, and a property is used in `expect(…).toEqual({ state: "b" })` and in a `test.each<[string, Partial<Item>]>` table
- **THEN** `refs` lists and `rename` edits each of these places, on tsgo and typescript-language-server

#### Scenario: One test config per package
- **WHEN** two packages of a monorepo each have an unlinked test config with other types
- **THEN** a rename of a property of one package that both use in tests edits all places

#### Scenario: Paths of the test config
- **WHEN** a test imports the source through a `paths` key that only the test config has
- **THEN** `refs` lists the uses in that test

#### Scenario: No test config
- **WHEN** no config owns the test file, and the types of the runner are installed in its package or in a folder above
- **THEN** `rename` edits the places inside `expect(…)`, and `check` reports no missing module

#### Scenario: JavaScript project without a config
- **WHEN** a project has only `.js` files and a `package.json`, and the types of the runner are installed
- **THEN** `refs` of a property lists the places inside `expect(…).toEqual({…})`
