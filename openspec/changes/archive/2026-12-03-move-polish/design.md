## Context

`lsp_move_file` runs `ctx.openDependents(handle, <file stem>)` before it asks the server (`src/tools/move-file.ts:146-156`). `openDependents` (`src/core/dependents.ts:135`) scans the tree for files that use the name, picks one file per project (groups with a project config first, then isolated files), and opens at most `MAX_DEPENDENT_FILES` = 12 of them per call. The rest are `unsearched`. A real move with any `unsearched` file returns `move not started: ... Repeat the call to load them`.

Reproduced on the pinned hono clone with the 0.5.0 build (a copy in the scratchpad, `dryRun` for the first call, a real call refused the same way):
- call 1: `move not started: 7 files use "url" in projects that are not loaded yet` (a dry run shows `11 edits in 10 files` plus `not searched` lines);
- call 2: `17 edits in 16 files`, no refusal.
That is 19 projects with the name, 12 opened, 7 left. Not a loading bug: a cap per call.

The messages: `asMove` rewrites a leading `rename` only, so two shared texts still say rename or symbol (see the proposal).

## Goals / Non-Goals

**Goals:** one `lsp_move_file` call per normal move on `hono-move-url`; error texts of a move that name a move.

**Non-Goals:** a new cap for other tools; changing what is edited; Python or Java work.

## Decisions

1. **Repeat the dependents step inside `lsp_move_file`.** Loop: call `openDependents`; stop when `unsearched` is empty, when `tooMany` is true, or when the round opened nothing (`opened === 0`, which includes a full open-file limit). Each round opens at least one file or stops, and the open-file limit (50) bounds the rounds, so no counter is needed. The result of the last round feeds the existing code (`capped` note, `unsearched` refusal, `warmingMs`). The time of each round's readiness wait is added up: if any round was not ready, the call keeps the warming message as today.
   - Alternative: a `limit` argument on `openDependents`, so one big step opens all. One tree scan instead of one per round, but it touches the shared interface (`tool-core`, test fakes) and one large readiness wait. Rejected for now: each extra round costs one more tree scan (a few hundred ms on hono); measure in the build, and switch to the argument only if the extra scans matter.
   - Alternative: raise `MAX_DEPENDENT_FILES`. Rejected: it changes every tool, and `lsp_rename` and the read tools were tuned with 12.
   - Alternative: do not refuse, just warn (`dryRun`-like note). Rejected: locked rule, a move is all-or-nothing and must not be incomplete.
2. **Keep the refusal.** It stays for `tooMany`, a full open-file limit and a file that was closed or not found. Text unchanged except through `asMove`.
3. **Error texts.**
   - `refusedPath` (`workspace-edit.ts:62`) says `the file is used in` when `rules.clientMove` is set (the move), else `the symbol is used in` (rename keeps its text and golden).
   - `write-files.ts:58`: `exists (a file would be moved there)`. It is the same wording for a Java rename that moves a file, and it is true for both.
4. **Language-neutral.** The loop is in the tool and uses only the existing provider-driven step. No import syntax, no folder names.

## Decisions without the user

- Decisions 1-4 above. They change no locked decision and no output format (two error texts are reworded, as the item line asks).
- `lsp_rename` keeps the two-call pattern for names used in more than 12 projects. The item names `lsp_move_file` only, and there is no data for rename.
- The A/B campaign is not re-run (it costs money). The measure is a script run on the pinned hono clone: first-call result and call count, before and after.

## Risks

- Opening up to about 19 projects before the first answer raises the wait of a first call and the memory of the server (the second call did the same work anyway, so the total is not higher).
- A huge workspace with more projects than the open-file limit still refuses with `tooMany`, as today.
