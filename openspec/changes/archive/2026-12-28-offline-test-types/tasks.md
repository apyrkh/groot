# Tasks

## 1. Failing tests first

- [x] 1.1 Fixtures with tiny fake runner types inside: an unlinked test config, a monorepo with one test config per package, no test config, hoisted types, a pnpm layout, a plain JS project. Tests of `rename`, `refs` and `check` on tsgo and ts-ls. Verify: they fail with missing places or false errors.
- [x] 1.2 A fake `npm` first on `PATH` that logs each call; `refs`, `rename`, `check`, `outline` and `def` on both engines. Verify: the log is not empty on the old build.

## 2. No install of types

- [x] 2.1 The setting of each engine. Verify: 1.2.

## 3. The hook

- [x] 3.1 `EngineSetup.beforeOpen` and documents beside in `server-handle.ts`: before every open, again after a restart. Verify: tests with the fake server.

## 4. Types

- [x] 4.1 `test-configs.ts`: who owns a file, with one config reader per server; an inherited `include` counts. Verify: unit tests.
- [x] 4.2 tsgo: the link in an in-memory `tsconfig.json`; `check` no longer says `not checked`. Verify: 1.1, `check-test-config.test.ts`.
- [x] 4.3 ts-ls and vtsls: the types of the test config in the types document; the external project stays for `check`. Verify: 1.1, with a source file that no test imports.
- [x] 4.4 The types document for files that no config owns, on every engine. Verify: 1.1.

- [x] 4.5 Files that the server read beside another are not opened. Verify: more test files than the open-file limit, `refs` and `rename`.
- [x] 4.6 The line about `paths` that the server lacks. Verify: a test on both engines.

- [x] 4.7 A real rename or move that misses uses behind `paths` or `baseUrl` is refused, and no write after an engine switch. Verify: tests of a test config with `paths`, and of one with an option that TypeScript 7 removed.

## 5. Release and check

- [x] 5.1 CHANGELOG `0.15.0`, D12 in `docs/project-context.md`. Verify: review.
- [x] 5.2 Compare with the build of main: 40 reading calls and 15 dry renames on this repo and two projects, times, 20 runs of 5 members, and the TypeScript 6 language service. Verify: numbers in the report; `bun run verify` is green.
