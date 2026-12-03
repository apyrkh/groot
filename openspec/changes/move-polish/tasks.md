## 1. Tests

- [ ] 1.1 `test/tools/move-file.test.ts`: a fake server and a tree with 19 dependent projects (more than 12); one real move call moves the file, no `not started` error; fails without the fix
- [ ] 1.2 A tree with more projects than the open-file limit: the move still refuses with the `tooMany` text (unchanged)
- [ ] 1.3 A move whose edit touches a file under `node_modules`: error text is `move refused: the file is used in ...`; the same edit in `lsp_rename` keeps `the symbol is used in` (existing golden)
- [ ] 1.4 `test/core/write-files.test.ts:238`: new text `exists (a file would be moved there)`; any Java rename golden that holds the old text

## 2. Fix

- [ ] 2.1 `src/tools/move-file.ts`: loop around `ctx.openDependents` (design decision 1); sum the wait time; keep the refusal for `tooMany`, a full limit or a file that was closed
- [ ] 2.2 `src/core/workspace-edit.ts:62`: the text depends on `rules.clientMove`
- [ ] 2.3 `src/core/write-files.ts:58`: the neutral text

## 3. Measure and check

- [ ] 3.1 Script on the pinned hono clone (copy, no change to the clone): `lsp_move_file src/utils/url.ts -> src/http/url.ts` real call: one call moves it, 17 edits in 16 files; also note wall time of that call against the two calls before. Record the numbers in `docs/BENCHMARKS.md` ("File move") as a short note, with no new claim of savings
- [ ] 3.2 Python: a move in the Python fixture (in place, and to another folder) gives the move or the clear refusal text; no Python code in tool or core
- [ ] 3.3 Java fixture tests stay green

## 4. Docs and verify

- [ ] 4.1 Mark D7 item 2 done in `docs/project-context.md`
- [ ] 4.2 `bun run verify`: build, typecheck, lint and tests pass. Stop any language server processes started
