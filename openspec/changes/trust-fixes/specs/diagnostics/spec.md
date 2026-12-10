## ADDED Requirements

### Requirement: Test files owned by a test config
A TypeScript or JavaScript file is owned by a test config when the `tsconfig.json` of its nearest folder that has one does not own it (also through its `references`), and a sibling config in that folder whose name marks tests (such as `tsconfig.test.json`, `tsconfig.spec.json`, `tsconfig.vitest.json`), not linked by `references` or `extends` of that `tsconfig.json`, includes it. Such a file SHALL be checked with that config's options and files, never with a config or an inferred project that leaves it out:
- With typescript-language-server, groot SHALL read the test config through the project's own TypeScript (`tsc -p <config> --showConfig`) and have the server check the file in a project of that config. No file SHALL be written for this.
- When the server cannot do that (tsgo, or the read or the request failed), the file SHALL get no diagnostics. Its section SHALL be `<path> — not checked`, then `(it belongs to <config>, which <server> cannot load; run the project's own check for that config)`; after a failed read, `which groot could not load` instead of `which <server> cannot load`. `<config>` is the config's path as other paths are printed.
- A `not checked` file SHALL not be in the `clean:` line and SHALL give neither exit code 1 nor 3 by itself.
Every other file SHALL be checked as before.

#### Scenario: Test file with its own types
- **WHEN** `tsconfig.json` sets `types: []` and excludes `test`, `tsconfig.test.json` extends it, adds the types of a test runner and includes `test`, and `groot check test/a.test.ts` runs on a workspace below TypeScript 7
- **THEN** stdout is `clean: test/a.test.ts` and the exit code is 0 (today: `TS2304` for the runner's global, `TS2307` for an import through the test config's `paths`, and `TS7006`)

#### Scenario: Real error in a test file
- **WHEN** the same test file also assigns a string to a `number` constant
- **THEN** the answer lists that one `TS2322` error and nothing else, and the exit code is 3

#### Scenario: Paths of the test config
- **WHEN** `tsconfig.test.json` maps `#lib/*` to `./src/*` in `paths` and the test file imports `#lib/lib`
- **THEN** the import is resolved and not reported

#### Scenario: tsgo on a TypeScript 7 workspace
- **WHEN** the workspace has TypeScript 7, so tsgo answers diagnostics, and `groot check test/a.test.ts` runs
- **THEN** stdout is `test/a.test.ts — not checked` and the line `(it belongs to tsconfig.test.json, which tsgo cannot load; run the project's own check for that config)`, and the exit code is 0

#### Scenario: Source file next to it
- **WHEN** `groot check src/lib.ts test/a.test.ts` runs and `src/lib.ts` is owned by `tsconfig.json`
- **THEN** `src/lib.ts` is checked with `tsconfig.json` as before
