## MODIFIED Requirements

### Requirement: Ranking and list
When a name has several matches, each SHALL get a tier from the language provider: 1 for an exported top-level declaration outside test files, 2 for any other declaration outside test files (members, non-exported names), 3 for a match in a test file. A provider without the hook SHALL give every match tier 2. Within tier 1, a match in a file that a project config owns SHALL come before a match in a file that no config owns; without any config all are equal. The order SHALL NOT use names of folders. Matches SHALL be ordered by tier, then by this rule, then by path, then by line. The list SHALL start with one line `<n> matches for "<name>"; run one:` (`at least <n> matches for "<name>"; the search was cut, so more may exist; run one:` when the search was cut), then print one ready command per match, with the user's flags kept, followed by `# <name as found>`, at most 5 lines. When more matches exist, one last line SHALL say how many and how many are in tests, and how to narrow: `+<n> more (<t> in tests): add a file, e.g. groot <cmd> <name> <file>`.

#### Scenario: Many matches
- **WHEN** a name has 12 matches, 4 outside tests and 8 in test files
- **THEN** the 4 non-test matches come first, 5 command lines are printed, then `+7 more (7 in tests): add a file, e.g. groot refs Context <file>`, and the exit code is 2

#### Scenario: Ready command runs
- **WHEN** the agent runs one printed command as it is
- **THEN** it answers with exit code 0

#### Scenario: A script outside every config
- **WHEN** `load` is exported in `scripts/load.ts`, which no config owns, and in `src/zload.ts`, which `tsconfig.json` includes, and `groot refs load` runs
- **THEN** the command for `src/zload.ts` is listed first, both are listed, and the exit code is 2

### Requirement: Header and pages of uses in tests
With `--tests` the header SHALL be `<name>: <n> uses in <m> test files`, or `<name>: no test uses it directly (<r> refs in all)` when no test file has a use, or `<name>: used in <m> test files, but outside every test` (`1 test file`) when the only uses in test files are outside every test. Several names, places, `--limit`, `--offset` (in uses) and the notes about files not searched SHALL work as in `refs`. `--snippets` or `--declaration` with `--tests` SHALL be a usage error.

#### Scenario: No test
- **WHEN** the name has 4 references and none is in a test file
- **THEN** the answer is `<name>: no test uses it directly (4 refs in all)` and the line about direct uses, with exit code 0

#### Scenario: Pages
- **WHEN** there are more uses than `--limit`
- **THEN** the header ends with ` (showing <a>-<b>)` and the page with `+<k> more → --offset <n>`

#### Scenario: Only outside every test
- **WHEN** one helper in one test file uses the name and no test does
- **THEN** the header is `<name>: used in 1 test file, but outside every test`, followed by the file and its line `outside every test: …`

## ADDED Requirements

### Requirement: Name in strings of tests
`refs <name> --tests` SHALL look for the name as a whole word inside strings and templates of the test files that it searches, except the titles of tests, and SHALL list the places that are not references in one line `the name is also in a string: <file>:<line>, …`, at most 5 places, then `+<n> more`. This SHALL hold also when the name has no references. A name in a comment SHALL NOT be listed. The exit code SHALL NOT change.

#### Scenario: A test that calls the function in a string
- **WHEN** `test/b.test.ts` has `run("total({ a: 1 })")` on line 3 and no test uses `total` in code
- **THEN** the answer of `groot refs total --tests` has the line `the name is also in a string: test/b.test.ts:3`

#### Scenario: Only a title
- **WHEN** the name is only in the title `test("total works", …)`
- **THEN** no such line is printed
