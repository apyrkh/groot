## 1. Tests

- [x] 1.1 `test/tools/test-coverage.test.ts`: the `sep-tests` fixture with 14 extra test projects (real ts-ls); one real move call moves the file; fails without the fix (the fake-server tree was not needed)
- [x] 1.2 The `tooMany` path is unchanged: the loop stops on `tooMany`; no new move test
- [x] 1.3 `test/core/workspace-edit.test.ts`: a protected file says "the file is used in" for a move and "the symbol is used in" for a rename (unit test, no golden)
- [x] 1.4 `test/core/write-files.test.ts:238`: new text `exists (a file would be moved there)`; any Java rename golden that holds the old text

## 2. Fix

- [x] 2.1 `src/tools/move-file.ts`: loop around `ctx.openDependents` (design decision 1); sum the wait time; keep the refusal for `tooMany`, a full limit or a file that was closed
- [x] 2.2 `src/core/workspace-edit.ts:62`: the text depends on `rules.clientMove`
- [x] 2.3 `src/core/write-files.ts:58`: the neutral text

## 3. Measure and check

- [x] 3.1 Script on the pinned hono clone (copy, no change to the clone): `lsp_move_file src/utils/url.ts -> src/http/url.ts` real call: one call moves it, 17 edits in 16 files; also note wall time of that call against the two calls before. Record the numbers in `docs/BENCHMARKS.md` ("File move") as a short note, with no new claim of savings
- [x] 3.2 Python: a move in the Python fixture (in place, and to another folder) gives the move or the clear refusal text; no Python code in tool or core
- [x] 3.3 Java fixture tests stay green

## 4. Docs and verify

- [x] 4.1 Mark D7 item 2 done in `docs/project-context.md`
- [x] 4.2 `bun run verify`: build, typecheck, lint and tests pass. Stop any language server processes started
