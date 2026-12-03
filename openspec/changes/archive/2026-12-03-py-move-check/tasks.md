## 1. Spike
- [x] 1.1 Write `spikes/s10-py-move.ts` on the S8 fixture code: flat, `src/` layout and namespace-package fixtures; record each returned `WorkspaceEdit` (read only)
- [x] 1.2 Question 1: same move on the three layouts, on basedpyright 1.40.2
- [x] 1.3 Question 2: request variants (opened files, target folder announced with `didChangeWatchedFiles`, folder pair, target present on disk)
- [x] 1.4 Question 3: newest basedpyright in `spikes/.cache/`, same cases; read release notes and issues for willRenameFiles and module moves
- [x] 1.5 Question 4 (skipped: the cause is in the server code): `analysis` settings that touch import roots
- [x] 1.6 Question 5: apply any full-path edit in a copy and run basedpyright on it; 0 import errors required, including `from ..util.mathx` and sibling importers
- [x] 1.7 Save `spikes/results/s10-py-move.json` (paths redacted); write "Spike S10 result" in `design.md`; choose outcome A or B by the design rules and write the reason under "Decisions without the user"

## 2. Build (after the user picks the outcome)
- [x] 2.1 (not taken, outcome B) Outcome A: change `src/providers/py/engines.ts` only (hook removed, narrowed or a version check); tests and golden for a move to another folder; `lsp_diagnostics` clean after
- [x] 2.2 Outcome B: replace the refusal text in `basedpyrightMoveCheck` with the true reason and one link (no version: it would break the golden on upgrade); update the golden
- [x] 2.3 Update the `file-move` delta spec scenario text to the real outcome; one line in `docs/project-context.md` D7 item 3; README line only if it names the limit
- [x] 2.4 `bun run verify`; diff scan for local paths and emails; `git diff --stat main -- src/tools src/core` empty

## 3. Clean up
- [x] 3.1 Stop any language server processes started by the spike (`pgrep -fl 'basedpyright|pyright'`)
