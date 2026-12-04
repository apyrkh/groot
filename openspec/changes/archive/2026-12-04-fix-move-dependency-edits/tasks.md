## 1. Reproduce

- [x] 1.1 Raw LSP probe on a fixture with a hand-made dependency: tsgo returns the extra edits (dependency and project file), ts-ls does not (design.md)
- [x] 1.2 Failing real tsgo test in `test/tools/tsgo.test.ts` (dependency and unresolved project import written at test time: `node_modules` is git-ignored)

## 2. Fix

- [x] 2.1 `EngineSetup.unrelatedMoveEdit` and the `ServerHandle` pass-through
- [x] 2.2 `EditRules.dropEdit` and `Parsed.dropped` in `src/core/workspace-edit.ts`, asked before the path checks
- [x] 2.3 `lsp_move_file`: ask the engine for edits outside the moved file; the note
- [x] 2.4 `samePathRewrite` in `src/providers/ts/move-edits.ts`, set on the tsgo engine

## 3. Tests

- [x] 3.1 tsgo: dry run and real move with the note (goldens `tsgo-move-unrelated*`), a dependency that imports the moved file still refuses
- [x] 3.2 ts-ls on the same files: same output as before, no note
- [x] 3.3 Fake server: dropped edits and note (goldens `move-unrelated*`), an unnamed `node_modules` edit refuses, a linked workspace package is edited at its real path, the moved file's edits are never asked about
- [x] 3.4 Unit tests: `samePathRewrite`, `dropEdit`

## 4. Docs and verify

- [x] 4.1 Update the note under D9 item 3 in `docs/project-context.md`
- [x] 4.2 Dry run on the large private TS repo (numbers only)
- [x] 4.3 `bun run verify`
