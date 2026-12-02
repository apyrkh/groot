## 1. Baseline

- [ ] 1.1 On the branch, before any code change, run `bun run verify`; save the test count (pass/skip/fail)

## 2. Search

- [ ] 2.1 Move the whole-word regex of `src/core/dependents.ts` into a shared `wordRegex(identifier)` (same pattern); verify the dependents tests pass with no edit
- [ ] 2.2 Create `src/core/mentions.ts` with the pure line search (`mentionsInText(text, regex, editedSet)` returning 1-based `{line, text}` entries) and `findMentions` (design.md Decision 1: `scanTree`, size limit, edited places skipped, lines in edited files first, signal respected); verify `bun check` passes
- [ ] 2.3 Add `findMentions` to `ToolContext` and wire it in `tool-core.ts` next to `openDependents`; verify `bun check` passes and `test/architecture.test.ts` is green (no runtime use in tools)

## 3. Output

- [ ] 3.1 Add `mentions` to `RenameInput` and print the block in `src/tools/format/rename.ts` (constants `MAX_MENTIONS = 10`, `MAX_MENTION_CHARS = 100`); verify with new cases in `test/tools/format-rename.test.ts` (none, few, over the cap, a long line)
- [ ] 3.2 In `src/tools/rename.ts` call `findMentions` after `plan()` and before the write, pass the result to `formatRename`; verify `bun check` passes

## 4. Tests

- [ ] 4.1 Unit tests for `mentionsInText` and `findMentions`: edited places skipped, whole-word only (`Foo` vs `FooBar`), a line with two matches counts once, oversize file skipped, abort, lines in edited files come before other files
- [ ] 4.2 Add a TS case to the rename tests: a comment and a test title keep the old name; verify the golden output
- [ ] 4.3 Add a Python case: an untyped call `x.name(` stays; verify the golden output
- [ ] 4.4 Verify that existing rename goldens that have no leftover mention are unchanged (the block is absent)

## 5. Measure and checks

- [ ] 5.1 On the pinned hono and click clones (as in the one-call-answers change), run the hono rename and the click `invoke` rename as dry runs; record the list size, whether the 4 `ctx.invoke` lines are in the first 10, and the added time; put the numbers in the PR text. If the added time is over about 1 s, reuse the `openDependents` scan instead of a second walk
- [ ] 5.2 Run `bun run verify`; verify it is green with the task 1.1 test count plus the new tests
- [ ] 5.3 Stop any LSP or other processes left by the test runs
