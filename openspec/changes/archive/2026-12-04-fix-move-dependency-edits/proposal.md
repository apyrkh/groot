## Why

With tsgo, the default TS engine since 0.6.0, `lsp_move_file` and `groot mv` refuse every move in a repo where a dependency has a certain kind of type file: `move refused: the file is used in node_modules/<dep>/… (under node_modules); groot does not edit that`. With `GROOT_TS_ENGINE=ts-ls` the same move works. Found in the review of PR #78 on a large private TS repo (every `mv --dry-run` failed there).

Cause, confirmed with raw LSP requests on a small fixture: tsgo answers `workspace/willRenameFiles` with the move's edits plus a rewrite of every relative import it cannot resolve into its shortest form, in any file of the program. A package that looks for optional types with `import("../../../node_modules/x/index.d.ts.mjs")` (the file does not exist, so the import never resolves) gets `../../x/index.d.ts.mjs`, which is the same path. The same happens in project files: `import "../src/missing.js"` in `src/a.ts` became `./missing.js`, an unasked write that groot applied silently. ts-ls returns neither edit. A resolved import is not touched.

So the edit is not unrelated to node_modules alone; it is unrelated to the move. The fix drops such edits wherever they are, by a rule the engine owns, and keeps every existing protection.

## What Changes

- New optional engine hook `EngineSetup.unrelatedMoveEdit({ path, oldText, newText })`: true for an edit the server is known to add to a move that has nothing to do with it.
- tsgo implements it: both texts are relative paths (`./`, `../`) and name the same path from the edited file's folder. An import of the moved file always names another path after the edit (old path before, new path after), so it is never dropped.
- `lsp_move_file` asks the hook for every edit outside the moved file, before the path checks. Edits it marks are not applied, in any file, and the answer adds one note: `(N edits in M files not applied: the server also rewrote paths that do not name the moved file)`. A dry run shows the same note.
- Every other check stays: a kept edit under `node_modules`, `.git`, an ignored folder or outside the root still refuses the whole move with the old message. So a real dependency that imports the moved file still refuses the move; a workspace package linked into `node_modules` is edited at its real path, as before.
- ts-ls, vtsls and the other languages have no hook: no change. `lsp_rename` is not changed.

## Capabilities

### Modified Capabilities
- `file-move`: new requirement "Edits unrelated to the move".
- `ts-provider`: the tsgo engine names its unrelated move edits.

## Impact

- `src/providers/types.ts` (hook), `src/lsp/server-handle.ts` (pass-through), `src/core/workspace-edit.ts` (`EditRules.dropEdit`, `Parsed.dropped`), `src/tools/move-file.ts` (the rule and the note), `src/providers/ts/move-edits.ts` (new, the tsgo rule), `src/providers/ts/engines.ts` (one line).
- Tests: unit tests for the tsgo rule and `dropEdit`; fake-server tests for drop, refusal and a linked workspace package; real tsgo and ts-ls tests on a fixture with a hand-made dependency. New goldens `move-unrelated*`, `tsgo-move-unrelated*`; existing goldens unchanged.

## Out of scope

- Reporting tsgo's behaviour upstream.
- Listing the dropped files: they hold no import of the moved file, so the agent has nothing to do with them.
