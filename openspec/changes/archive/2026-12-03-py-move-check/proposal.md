## Why

`lsp_move_file` on Python works only for a rename in the same folder. A move to another folder is refused by the engine hook `basedpyright` (`src/providers/py/engines.ts:148-151`), because in spike S8 the server answered with a wrong edit: it renamed only the last name (`pkg.util.mathx` to `pkg.util.summ` for a move to `pkg/lib/summ.py`), even when `pkg/lib/__init__.py` existed (`openspec/changes/archive/2026-12-03-file-rename/design.md`, S8 block). Nobody has found out why. The S8 fixture was tiny, one server version (1.40.2) was tried, and the refusal text says only "not for a move to another folder", not whether the server cannot do it or we ask wrongly. Python is half of the agents' move use cases, and a file move across packages is the common one. This is D7 item 3 (`docs/project-context.md`, "D7. v0.6").

## What Changes

- A spike at $0: find the cause of the wrong edit, using only requests to the Python server (`workspace/willRenameFiles` and the facts around it), on a fixture. No money, no accounts.
- If the server can give right edits for a move to another folder (by a different request, a different set of facts sent to it first, a newer version, or a setting): the engine hook changes so the move works. All of it stays in the Python engine (`src/providers/py/`).
- If it cannot: the refusal stays, and its text says why, with the server version and a link to the issue or source that explains it.
- No Python-only workaround in tool or core code: no import rewriting in groot, no dotted-path logic outside the Python provider.
- The spike writes its result in the design (and in `docs/project-context.md` D7 item 3, as one line) so the next reader does not repeat it.

## Capabilities

### Modified Capabilities
- `file-move`: the Python behavior for a move to another folder: right edits or a refusal whose text names the real reason.

## Impact

- Spike script: `spikes/s10-py-move.ts` (throwaway, like S8; reuses `spikes/lib/lsp.ts`). Results in `spikes/results/s10-py-move.json` (paths redacted).
- Outcome A (fix): `src/providers/py/engines.ts` (hook removed or narrowed, maybe a setting or a pre-request), `test/tools/python.test.ts`, golden `test/tools/golden/py-move-other-folder.txt`, README line if it names the limit.
- Outcome B (refusal): the text in `basedpyrightMoveCheck` and its golden only.
- No change to `src/tools/`, `src/core/` or the tool schema budget.
- Unknown: whether a fix needs a newer basedpyright than the one users install. The spike decides if we state a minimum version or keep the refusal.
