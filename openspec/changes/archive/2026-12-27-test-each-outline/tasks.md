# Tasks

## 1. Table and conditional tests

- [x] 1.1 Add the `selectionRange` capability to the client and the fake LSP server. Verify: a caps test.
- [x] 1.2 Provider: find the candidate positions, and make the shown name from the call's text (array, multi-line, template, title on its own line, computed title). Verify: unit tests for each form.
- [x] 1.3 Shared step: ask for the ranges, place the entries in the symbol tree, replace the callback's `<function>`; no request without a candidate; a failed request gives the outline without these entries. Verify: unit tests with the fake server, for each of these cases.
- [x] 1.4 Use the step in `outline`, which `at` and `grep` read. Verify: `test/shell/habits.test.ts` covers every scenario of the spec delta on both engines, with a new fixture (invented content); the old "no `.each` entry" check is replaced; goldens updated and read through.
- [x] 1.5 A note when the server gives no ranges. Verify: a fake-server test for no support, an error and an empty answer.

## 2. Titles

- [x] 2.1 Cut at 300 characters; read a title that the server cut from the source. Verify: the "Long title" scenario on both engines.

## 3. Release

- [x] 3.1 Version 0.14.0, release notes and the status in `docs/project-context.md`. Verify: `bun run verify` is green.
- [x] 3.2 Check the built `groot` on the reported file, read-only. Verify: all 7 tests are listed.
