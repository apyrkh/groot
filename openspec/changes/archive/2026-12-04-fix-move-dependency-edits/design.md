## Context

`lsp_move_file` sends `workspace/willRenameFiles` and passes the answer to `parseWorkspaceEdit` with the `lsp_rename` rules: an edit outside the root or under a protected folder refuses the whole move. tsgo (TS 7.0.2) adds edits that do not belong to the move (see proposal.md). Probe on a fixture, raw LSP, same request to both engines:

- tsgo: `node_modules/dep/internal/types.d.mts` `../../../node_modules/undici-types/index.d.ts.mjs` → `../../undici-types/index.d.ts.mjs`; `src/broken.ts` `../src/missing.js` → `./missing.js`; plus the two real importer edits.
- ts-ls: only the two real importer edits.
- A resolved but long import (`../src/catalog` from `src/`) is not rewritten by either.

## Decisions

1. **Drop by "same path", not by folder.** The extra edits are path rewrites that name the same path before and after. That test is exact: an import of the moved file names its old path before and its new path after, so it never matches. A rule like "drop every edit under `node_modules`" would also hide a real dependency on the moved file, and would miss the project-file case.
   - Alternative: drop edits under `node_modules` whose text does not contain the moved file's name. Rejected: a guess, and it leaves the project-file writes.
2. **The engine owns the rule.** What tsgo adds is engine knowledge, so the test lives in `src/providers/ts/move-edits.ts` behind `EngineSetup.unrelatedMoveEdit`. Tool and core know only "the engine says this edit is not part of the move". The tool never asks about edits of the moved file (they follow from its new folder).
3. **Before the path checks.** `parseWorkspaceEdit` gets `EditRules.dropEdit`, asked for each edit after the real path is known and before `refusedPath`. A file whose edits are all dropped is never checked or written. A file with any kept edit gets every check, so the old refusal stays for real dependency edits.
4. **One note, counts only.** `(N edits in M files not applied: the server also rewrote paths that do not name the moved file)`, after the mentions list, the same in a dry run. No file list: nothing to do there.
5. **Linked workspace packages.** No new code: edit paths are real paths already, so `node_modules/pkg` → `packages/pkg` is edited at `packages/pkg`. A test locks it.

## Decisions without the user

- Decisions 1-5. The user approved the fix and its goal (move works with tsgo, nothing under `node_modules` written, one short note). Decision 1 widens it to project files after the cause was found: same rule, and it stops an unasked write.
- The new text is a note line only; no change of a locked decision or the output format.
