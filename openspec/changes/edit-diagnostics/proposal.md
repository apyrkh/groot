## Why

After `lsp_rename` or `lsp_move_file` an agent spends one more turn on a type check (`tsc`, or `lsp_diagnostics`) to learn whether the edit broke something. This is D8 item 1 (`edit-diagnostics`). The user's goal for D8: agents finish refactors in fewer turns, so the information comes in the answer the agent already gets.

## What Changes

- `lsp_rename` and `lsp_move_file` (real runs, not `dryRun`) end with a short block: the **new** errors and warnings in the files the edit wrote. New means: in a written file after the edit, and not in the same file before it, compared by code and message (not by line, because lines shift). Old errors of a messy file are not repeated.
- The errors come from the diagnostics server (the `diagnostics` purpose that `lsp_diagnostics` and `lsp_fix_imports` use). On a workspace below TypeScript 7 that is ts-ls with the workspace TypeScript, never tsgo (the D7 trust rule).
- The check has a time cap. When it does not finish in time (a cold server, a huge edit) or fails, the block is one line that says the errors were not checked and names `lsp_diagnostics`. It never says "no new errors" without knowing.
- `lsp_fix_imports` replaces its per-file `errors left: N (lsp_diagnostics lists them)` with the same block shape: the errors left in the fixed files, listed (first few), so the three tools read the same and nothing is said twice.
- No new tool and no new argument. `dryRun` answers do not change.

## Output

Rename with no new errors:
```
Renamed mergePath → joinPaths: 28 edits in 3 files (applied)
src/hono-base.ts: 31:10, 210:21
...
no new errors in the 3 changed files
```
Move that broke something:
```
Moved src/util/math.ts → src/lib/sum.ts: 2 edits in 2 files (applied)
...
new errors in the changed files: 1 error
E src/app.ts:4:10  TS2305 Module '"./lib/sum"' has no exported member 'add'.
```
Not ready in time:
```
new errors not checked: the checker took longer than 4 s (lsp_diagnostics checks the changed files)
```
At most 5 lines are listed, errors first, then `+K more (lsp_diagnostics lists them)`.

## Capabilities

### New Capabilities
- `edit-diagnostics`: the error block of the edit tools: which files, the "new" rule, the server, the time cap, the format.

### Modified Capabilities
- `import-fixes`: the `errors left` line becomes the shared block (errors left, listed).

## Impact

- New `src/tools/edit-check.ts` (before and after reads, the time cap) and `src/tools/format/edit-errors.ts` (pure formatter, goldens).
- `src/tools/rename.ts`, `src/tools/move-file.ts`, `src/tools/fix-imports.ts` and their formatters.
- `src/core/tool-core.ts`: `ctx.server` takes an optional `signal` for its readiness wait, and a lease taken after the call answered is let go at once (the capped check may still be starting a server).
- Tests: formatter goldens, real-engine tests on the TS and Python fixtures, updated goldens of the rename, move and fix-imports answers.
- Measure: the A/B harness, `hono-move-url` and `hono-rename` with groot, before and after, a few repeats, sonnet, about $2 at most. Added time per call, warm and cold, on the pinned hono clone.
- Languages: TypeScript first; Python checked; Java only if no Java work is needed and CI stays green. No language rule in tool or core code.

## Out of scope

- Errors in files the edit did not write (a whole-project check). The agent can still run `tsc`.
- A hook after the agent's own `Edit` (D8 item 2).
- Keeping or removing `lsp_fix_imports` (D8 item 3).
