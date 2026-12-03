## 1. Tests that fail before the fix

- [ ] 1.1 In `test/tools/move-file.test.ts`, add: a pure move `src/util/math.fake` → `src/lib/math.fake` with a `null` answer, importers only in `src/util/sib.fake` (`./math`) and `src/util/sub/n.fake` (`../math`); expect an error, golden `move-no-edit-sibling-refused`, the old file unchanged and no `src/lib`; verify it fails now
- [ ] 1.2 Add: the same files with a 0-edit dry run; expect the two lines in the text mentions list; verify it fails now
- [ ] 1.3 Add `mentionPattern` unit tests: with no edits, a pure move has `near` with the old folder and matches `./math`, `../math`, `.math`, `import math`, `MathX`-style bare words; with edits, no `near`; a rename with a new name and a root file stay as today

## 2. Fix

- [ ] 2.1 `src/core/mentions.ts`: add optional `near: { dir, regex }` to `MentionPattern`; `findMentions` uses `near.regex` for files under `near.dir` (edited and scanned files); add a unit test in `test/core/mentions.test.ts`
- [ ] 2.2 `src/tools/move-file.ts`: `mentionPattern(root, from, to, noEdits)` adds `near` on a pure move with no edits; compute `noEdits` before the search and pass it; verify tasks 1.1-1.3 pass
- [ ] 2.3 Add a test: a pure move where the server returns edits and a sibling has `math.add(1)`; the output is the same as before (that line not listed); verify the existing move goldens are unchanged

## 3. Spec and docs

- [ ] 3.1 Note the fix as a small fix line under D6 in `docs/project-context.md`
- [ ] 3.2 Run `bun run verify`; verify typecheck, lint and tests pass, and the schema token count is unchanged
