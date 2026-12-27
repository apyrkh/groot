# Proposal

## Why

An agent in a usage project outlined a test file and saw 4 of its 7 tests: the 3 `test.each` tests were missing, with no note. A missing test looks like no test. That project has about 250 `test.each` calls. It also has 794 of about 5,280 plain titles over 100 characters, which the outline cuts; 11 are over 150 and 1 is over 300.

## What Changes

- `outline` lists table and conditional tests (`test.each`, `it.for`, `describe.each`, `test.skipIf`, `runIf`, `todoIf`, `if`) as test entries, on both TS engines. Before, they had no entry, or the entry `function <function>`.
- The range of such an entry starts at the call, so it holds the table. The name leaves the table out: `test.each("adds %i")`.
- `at` and `grep` name these tests the same way.
- When the server gives no ranges for such a call, `outline` ends with a note that names the lines.
- A test title is cut at 300 characters, not 100. No new option.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts-provider`: "Test calls in the outline" (the title limit); new "Table and conditional test calls" and "Note on tests that may be missing".

## Impact

`src/providers/types.ts`, `src/providers/ts/outline.ts`, `src/providers/ts/index.ts`, `src/lsp/caps.ts`, `src/lsp/server-supervisor.ts`, `src/tools/outline.ts`, `src/tools/test-calls.ts` (new); the fake LSP server, tests, fixtures and goldens. One more server request for a file that holds such a call. No new dependency.
