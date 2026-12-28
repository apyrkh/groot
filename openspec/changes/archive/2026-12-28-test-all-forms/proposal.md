# Proposal

## Why

`groot outline` lists a test only when its function stands right inside the call. `test("x", wrap(() => {}))`, `test("x", check)` and `it.todo("x")` are missing, with no note, so whole test files look empty. In the test files of the usage projects 491 of 13,669 test calls are missing, 455 of them in wrapped tests.

An agent that used groot for a day also asked for two more things: "which tests use this?" (it tried `groot refs --tests`), and an answer from `groot at` for a line outside every symbol: one such line made a call with many places end with an error code.

This is D12 item 4.

## What Changes

- `outline`, `at` and `grep` know every test call and hook, whatever its callback. The range is the whole call, the name comes from the source.
- Tests inside `rows.forEach(…)` in a `describe` are listed too.
- A helper with a runner's name (`const context = (id) => …`) and a call without a title are no tests.
- New: `groot refs <name> --tests`, the tests that use a name directly, each with its title and range. Plain `refs` does not change.
- `groot at` answers for a line outside every symbol, with exit code 0. A missing line or file stays an error.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts-provider`: test calls in the outline, what is no test, the note on missing tests.
- `outline`: tests inside a callback that is left out.
- `shell-command`: `refs --tests`, `at` for a top-level line.

## Impact

- Code: `src/providers/ts/` (a new `test-calls.ts` in place of the last part of `outline.ts`), `src/providers/types.ts`, `src/tools/` (`outline.ts`, `test-calls.ts`, `references.ts`, a new `test-references.ts` with its format), `src/shell/`, the instructions block.
- `outline` asks the ranges of each test call: one more request for a test file that had none.
- No new dependency.
