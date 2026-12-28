# Spec Delta

## ADDED Requirements

### Requirement: No install of types
No engine SHALL install type packages: groot SHALL turn off the automatic type acquisition of tsgo, typescript-language-server and vtsls. No command SHALL start `npm` or use the network.

#### Scenario: Test file whose types are not installed
- **WHEN** a test file outside `tsconfig.json` imports `bun:test`, no types are installed, and `refs`, `rename`, `check`, `outline` or `def` runs, on tsgo or typescript-language-server
- **THEN** no `npm` process is started, and the same command gives the same answer each time

### Requirement: Types of files outside every loaded config
Before the server opens a file that its nearest `tsconfig.json` or `jsconfig.json` leaves out (also through `references`), groot SHALL give the server the types of that file. Nothing SHALL be written to the disk.
- **A test config owns the file** (see diagnostics "Test files owned by a test config"): tsgo SHALL read the file in the project of that config, with its types, options and `paths`, and the other files of that config SHALL be searched without being opened. typescript-language-server and vtsls SHALL know the `types` of that config, looked up in its `typeRoots` too.
- **No config owns the file:** the installed types of Node and Bun, and for a test file also those of Jest, Mocha, Jasmine and the Vitest globals, SHALL be known in it. They are looked up from the nearest folder with a `package.json`, as the file's own imports are.
- Types that are not installed SHALL be skipped with no error in the answer.

#### Scenario: Unlinked test config
- **WHEN** `tsconfig.test.json` holds the types of a runner and owns `src/model.test.ts`, which `tsconfig.json` excludes, and a property is used in `expect(…).toEqual({ state: "b" })` and in a `test.each<[string, Partial<Item>]>` table
- **THEN** `refs` lists and `rename` edits each of these places, on tsgo and typescript-language-server

#### Scenario: One test config per package
- **WHEN** two packages of a monorepo each have an unlinked test config with other types
- **THEN** a rename of a property of one package that both use in tests edits all places

#### Scenario: Two test configs of one name in one package
- **WHEN** two folders of one package each have an unlinked `tsconfig.test.json` with other types
- **THEN** `rename` edits the places inside `expect(…)` in the tests of both

#### Scenario: Test in a folder that starts with a dot
- **WHEN** a test config includes `**/*.test.ts`, which leaves out `.book/x.test.ts`, and that file uses the property
- **THEN** the file is opened itself, and `rename` edits its places

#### Scenario: Paths of the test config on tsgo
- **WHEN** a test imports the source through a `paths` key that only the test config has
- **THEN** `refs` lists the uses in that test

#### Scenario: Source file that no test imports
- **WHEN** `src/other.ts` uses the property and no test imports that file
- **THEN** `refs` and `rename` have its places too, on tsgo and typescript-language-server

#### Scenario: More test files than can stay open
- **WHEN** a test config owns more test files with the name than the open-file limit, on tsgo
- **THEN** `refs` lists all of them with no `not searched` line, and `rename` writes them all

#### Scenario: Move of a file that tsconfig.json lists
- **WHEN** `mv` moves a file that `tsconfig.json` lists in `files`, and an unlinked test config is there
- **THEN** only that path changes in `tsconfig.json`

#### Scenario: No test config
- **WHEN** no config owns the test file, and the types of the runner are installed in its package or in a folder above
- **THEN** `rename` edits the places inside `expect(…)`, and `check` reports no missing module

#### Scenario: JavaScript project without a config
- **WHEN** a project has only `.js` files and a `package.json`, and the types of the runner are installed
- **THEN** `refs` of a property lists the places inside `expect(…).toEqual({…})`

### Requirement: Note on settings that the server lacks
When an open file that no loaded config owns imports an existing file through a `paths` key or the `baseUrl` of its test config (else of its nearest config), no installed package has that name, and the file has more mentions of the symbol than the answer has places, the answer of `refs`, `brief`, `impl` and a dry `rename` SHALL have one line: `(the language server did not load <config>, whose `paths` or `baseUrl` are used in <files>; uses there may be missing)`. A real `rename` SHALL then be refused, with nothing written: `rename not started, nothing written: the language server did not load <config>, whose `paths` or `baseUrl` are used in <files>, so uses of "<name>" there may be missed. Use --dry-run for the edits known now and change the rest by hand`. `mv` SHALL do the same, with `move` in the text, when such a file imports the moved file by a path that is not relative and the edit does not change that import. A file that the config of a folder above holds is not such a file: the server loads that config.

#### Scenario: Paths of the test config on typescript-language-server
- **WHEN** `tests/model.test.ts` imports `#app/model`, a key that only `tsconfig.test.json` has, and uses the property
- **THEN** `refs` ends with that line, which names `tsconfig.test.json` and `tests/model.test.ts`

#### Scenario: Real rename or move
- **WHEN** in that project a real `rename` of the property, or a real `mv` of `src/model.ts`, runs on typescript-language-server
- **THEN** nothing is written, the exit code is 1, and stderr names `tsconfig.test.json` and `tests/model.test.ts`

#### Scenario: Test config with a removed option
- **WHEN** `tsconfig.test.json` sets `baseUrl`, which TypeScript 7 removed, and a real `rename` runs with the default engine
- **THEN** the call ends on typescript-language-server: all places are written, or, when a test imports through that `baseUrl`, none

#### Scenario: All uses found
- **WHEN** another test imports the symbol by a relative path and something else through the key
- **THEN** the line does not name that test
