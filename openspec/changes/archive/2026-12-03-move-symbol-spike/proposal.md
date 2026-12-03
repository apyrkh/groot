## Why

D7 item 6. `lsp_move_file` moves a whole file. Agents also move one function or class to another file, and then fix the imports by hand (path aliases, barrels, relative paths) and run the type check again. The TS language servers have refactors for this ("Move to file", "Move to a new file"). Nobody has tested whether they are reliable through LSP on both engines, with groot's client. We do not know if a `lsp_move_symbol` tool is worth building. This spike answers that at $0, before any tool is planned.

## What Changes

- Add one spike script `spikes/s11-move-symbol.ts` (S11). It drives the move refactors on ts-ls (typescript-language-server) and on tsgo, on the pinned bench repos, and checks the result with the project's own `tsc`.
- Commit raw results as `spikes/results/s11-*.json` (paths redacted).
- Write a "Spike S11 result" block into `docs/project-context.md` (A7, with the other spikes): per case and engine pass or fail, the exact request shapes that worked, and a recommendation for the next build order.
- No tool, no change in `src/`. If the spike shows the move is reliable, the recommendation says what a tool item would be. The decision is the user's.

The spike answers these questions:

1. Does each engine offer a move-to-file refactor through `textDocument/codeAction`, and with which kinds and titles?
2. What does it take to apply it: a direct `edit`, or a `command` (for example `_typescript.moveToFileRefactoring`) with a client-side choice of the target file? What arguments does it need?
3. Does the edit hold file creation, file contents for the target, and the import updates in all importers (relative, path alias, barrel re-export)?
4. After the edit is applied to disk, does the project's own `tsc` report no new errors?
5. Where the answer is no: is it a server gap (no action, no edit, wrong edit) that groot cannot fix without language rules in the tool? If so, the answer for that engine is "not reliable".

## Capabilities

### New Capabilities

### Modified Capabilities
- `engine-spikes`: S11 result goes into A7 with a recommendation; a spike that edits files works in a throw-away copy.

## Impact

- New: `spikes/s11-move-symbol.ts`, `spikes/results/s11-*.json`, a run line in `spikes/README.md`, small additions to `spikes/lib/` only if needed (code action request, apply-edit helper).
- Changed: `docs/project-context.md` (A7: S11 result block; D7 item 6 gets the outcome).
- No change to `src/`, the README, root dependencies, CI or `npm pack`.
- No accounts, secrets, publishing or installs. The pinned clones (`hono`, `tse`) come from `spikes/README.md` and are not committed. tsgo comes from the spikes' `typescript7` alias.
