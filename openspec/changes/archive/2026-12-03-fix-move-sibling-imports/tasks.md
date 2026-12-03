## 1. Tests

- [x] 1.1 In `test/tools/move-file.test.ts`: a pure move `src/util/math.fake` → `src/lib/math.fake` with a `null` answer, importers only in `src/util/sib.fake` (`./math`) and `src/util/sub/n.fake` (`../math`); expect an error, golden `move-no-edit-sibling-refused`, the old file unchanged and no `src/lib`; a dry run lists both lines (the preview)
- [x] 1.2 A pure move where the server returns edits and a sibling has `math.add(1)`: that line is not listed (unchanged path)
- [x] 1.3 `noEditSearch` unit tests: a pure move keeps lines under the old folder and the folder form elsewhere, not the name alone elsewhere, not the moved file's own lines; a new name or a root file gives none

## 2. Fix

- [x] 2.1 `src/tools/move-file.ts`: add `noEditSearch` (simpler than the planned `near` field, see design.md decision 4); compute `noEdits` before the mention search and use it then; verify the tests of section 1 pass and fail without the fix

## 3. Docs and verify

- [x] 3.1 Note the fix as a done small fix under D6 in `docs/project-context.md`
- [x] 3.2 Run `bun run verify`; verify typecheck, lint and tests pass
