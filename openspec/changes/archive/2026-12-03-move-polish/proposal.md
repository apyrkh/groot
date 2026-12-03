## Why

`lsp_move_file` costs two calls on a normal move, and one turn is wasted. In the `hono-move-url` bench (4 of 4 groot runs) the first call refused and the second moved the file (`docs/BENCHMARKS.md`, "File move"). The move itself is right. Also, some error texts of a move speak of a "rename" or a "symbol". This is D7 item 2 (`move-polish`).

Cause of the refusal, reproduced on the pinned hono clone with the 0.5.0 build:
- `lsp_move_file` calls `openDependents(handle, "url")` once (`src/tools/move-file.ts:148`). It opens one file per project that uses the name, at most `MAX_DEPENDENT_FILES` = 12 per call (`src/core/dependents.ts:10`, the `chosen` slice).
- Hono has 19 such projects (tests, `adapters/*`, `benchmarks/*`, `runtime-tests/*`). 12 are opened. The other 7 come back as `unsearched`.
- A real move with `unsearched` files stops (`move-file.ts:152-154`): `move not started: 7 files use "url" in projects that are not loaded yet ... Repeat the call to load them (1 more call)`.
- The second call finds those 12 projects open, opens the last 7, and the move works (17 edits in 16 files; the dry run shows the same).

So the refusal is not about a missing project. The files are loaded one call too late, because of a per-call cap that was made for read tools. The agent only has to repeat the same call, so the refusal buys nothing.

Error texts. A move reuses the shared texts of `lsp_rename`, and `asMove` (`move-file.ts:45`) fixes only a leading `rename`. These still say rename or symbol in a move:
- `src/core/workspace-edit.ts:62`: `move refused: the symbol is used in <file> (under <dir>); groot does not edit that`.
- `src/core/write-files.ts:58`: `move refused, nothing written: <file> exists (the server wants to rename a file to it)`.

## What Changes

- `lsp_move_file` loads all dependent projects in one call: it repeats the dependents step while the last round opened files and some are still unsearched, then goes on. The refusal stays, for the cases where repeating cannot help (the open-file limit, `tooMany`, or a file that could not be opened). No change to the 12-file cap and no change to `lsp_rename`, `lsp_references`, `lsp_definition`.
- Move error texts: the "symbol" text says what the move did (`move refused: the file is used in ...`, only when the edit rules carry a client move), and the write text is neutral (`exists (a file would be moved there)`, used by the move and by Java renames).

## Output

No new format. A move that refused on the first call now succeeds on it. The notes `not searched:` and the refusal text stay for the cases above. Two error texts change as written above.

## Capabilities

### Modified Capabilities
- `file-move`: the dependent projects are all loaded before the edit request; error texts of a move do not say rename or symbol.

## Impact

- `src/tools/move-file.ts`: a loop around `ctx.openDependents` (pure use of the existing step, `capped` and `unsearched` of the last result).
- `src/core/workspace-edit.ts`, `src/core/write-files.ts`: two text changes.
- Tests: `test/tools/move-file.test.ts` (a monorepo fixture with more than 12 dependent projects: first call moves), `test/core/write-files.test.ts:238` (text), a golden for the "file is used in" text.
- Measure: calls per `lsp_move_file` move on `hono-move-url`, now 2, target 1. Checked with a script on the pinned hono clone (first call result), not a new paid A/B campaign.
- Languages: TypeScript first (the loop is language-neutral). Python: a move in the Python fixture is checked and says clearly when not supported (`py-move-check` is item 3). Java: only stays green.
- No new dependency, no schema change, no language rule in core or tool code.

## Out of scope

- The 12-file cap and the same two-call pattern in `lsp_rename` for a name used in more than 12 projects. No evidence in a task; `lsp_rename` has the cap for a reason (a large wait before a read-only answer). Revisit only with data.
- Editing `jsr.json` and other non-source files (agents still edit it by hand): groot applies only what the server returns.
- Python moves to another folder (item 3, `py-move-check`).
