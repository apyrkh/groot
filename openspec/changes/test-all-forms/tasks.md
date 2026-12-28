# Tasks

Tests of the server's behaviour run on both engines.

## 1. Every test call

- [ ] 1.1 A guard test: the outline of each test file of this repo against the test calls of the TypeScript 6 parser (count, title, range). Verify: it fails before 1.2 for the missing forms.
- [ ] 1.2 Provider: `find` and `read` for every test call and hook, with the rules of design.md 4 and 5; the code that repairs the server's names is deleted. Verify: unit tests and a fixture for each scenario of the ts-provider spec.
- [ ] 1.3 Core: place the entries in one pass, replace callbacks without a name, lift tests out of callbacks that are left out. Verify: fake-server tests; the habits goldens, read through.
- [ ] 1.4 Compare on the usage projects, read-only, and on source files. Verify: zero missing, zero extra, or each rest explained.

## 2. `refs --tests`

- [ ] 2.1 The format, locked by goldens. Verify: each form of the shell-command spec.
- [ ] 2.2 The search: uses in tests, pages, notes; the flag and its errors. Verify: a fixture on both engines; the goldens of plain `refs` do not change.
- [ ] 2.3 `--help` and the instructions block within its budget. Verify: the block tests.

## 3. `groot at` outside every symbol

- [ ] 3.1 An answer with exit code 0. Verify: the scenarios of "Symbol around a line".

## 4. Release and check

- [ ] 4.1 Lines in the CHANGELOG section `0.15.0`. Verify: review.
- [ ] 4.2 Times of `outline`, `at`, `grep` on test files, also with 1,000 tests, and of `refs --tests`. Verify: numbers in the report; `bun run verify` is green.
