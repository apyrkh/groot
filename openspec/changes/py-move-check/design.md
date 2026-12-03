## Context

Known facts (all from `file-rename`, spike S8, 2026-12-03; fixture in `spikes/s8-file-rename.ts:32-42`, result in `spikes/results/s8-file-rename.json`):

- **basedpyright 1.40.2** declares `workspace.fileOperations.willRename` with glob `**/*`. Same-folder rename: right for `from pkg.util.mathx import add`, `from pkg.util import mathx`, `import pkg.util.mathx`, `mathx.add` uses and the sibling `from .mathx import add`. It misses the parent-relative `from ..util.mathx import add` in another package.
- Move `pkg/util/mathx.py` to `pkg/lib/summ.py`: edits rename only the last name (`mathx` to `summ`, 5 places in `pkg/app.py`, 1 in `pkg/util/near.py`), not the package path. `pkg/lib/__init__.py` existed. Result: wrong imports (`pkg.util.summ`).
- Folder rename `pkg/util` to `pkg/helpers` works for the same-parent case (`util` to `helpers`).
- **pyright 1.1.414** has no `fileOperations`; the request fails with `Unhandled method workspace/willRenameFiles`. The tool already says so (`file-rename` design, "Support check").
- The refusal is `basedpyrightMoveCheck` (`src/providers/py/engines.ts:145-151`): it compares `dirname(from)` and `dirname(to)`; installed only for `basedpyright` (`engines.ts:185`) through `EngineSetup.checkFileMove` (`src/providers/types.ts:151`), called from `src/tools/move-file.ts:185`. Tests: `test/tools/python.test.ts:260-280`, golden `test/tools/golden/py-move-other-folder.txt`.
- The tool sends `willRenameFiles` before anything moves on disk, with the files open and synced (as S8 did). Python engines are tried in the order basedpyright, pyright (`engines.ts:8`).

Not known:
- Why the edit keeps only the last name. Candidates: a limit of the server's rename-module provider for moves; the old and new folder not being known as packages or import roots to the server at that moment; a mismatch between the move target and the import resolution (`autoSearchPaths`, `src/` layout, `pyproject.toml`); a bug fixed in a newer release.
- Whether the same happens with one-file moves in a `src/` layout, namespace packages (no `__init__.py`), or when the target folder is new.

## Goals / Non-Goals

**Goals:**
- A cause, stated in one sentence, with evidence from requests to the server.
- Either a working move to another folder through the server, or a true refusal text.

**Non-Goals:**
- No import rewriting in groot. No Python import syntax in tool or core code.
- No folder moves (`file-rename` non-goal stays).
- No new Python server, no bundled copy of a server.

## Decisions

### 1. Spike method

One script `spikes/s10-py-move.ts` (throwaway, built on `spikes/lib/lsp.ts` and the S8 fixture code), at $0. For each case it starts basedpyright, opens the importer files, sends `workspace/willRenameFiles` and records the returned `WorkspaceEdit` (read only, nothing written). Questions and how each is answered:

1. **Is it the layout or the server?** Same move on three fixtures: S8 flat layout; `src/` layout with `pyproject.toml`; the same with no `__init__.py` (namespace packages). If any gives full-path edits, the cause is in how the server sees the project, and the engine can fix it.
2. **Is it what we send?** Variants of the request: the old and new file as separate `didOpen` before the request; `didChangeWatchedFiles` created for the target folder first (the jdtls lesson); the file list with the folder pair instead of the file pair; the target already created as an empty file on disk. Same edit means the request is not the lever.
3. **Is it the server version?** Run the same cases on the newest published basedpyright (pip or npm, in `spikes/.cache/`, gitignored) next to 1.40.2. Read the release notes and issues for "willRenameFiles", "move", "rename module" in the basedpyright and pyright repos (web, free).
4. **Is it a setting?** Sweep the `analysis` section the engine sends (`engines.ts:169-173`) for anything that touches import roots, only if the first three give no lead. Record, do not guess.
5. **Check the edit is right, not only full-path.** For any case that returns full-path edits, apply them in a copy and run `basedpyright` on the copy: 0 import errors, and the old run (wrong edit) shows the errors. Include `from ..util.mathx` (the parent-relative miss) and the sibling importers, so the move case is judged on the same importers as the rename.
6. **Cost of a fix.** Calls and time per move; whether a fix needs a minimum server version.

### 2. Two outcomes

- **A, the server can (some request or setup or version gives right edits):** change only `src/providers/py/engines.ts`. If a newer version is needed, the hook becomes a version check: refuse below the minimum, with that text. If a different request is needed, that is a field in `EngineSetup`, not a Python branch in the tool (decide in build; the tool today has `checkFileMove` only). Tests: fixture moves to another folder, golden, `lsp_diagnostics` clean after.
- **B, the server cannot:** keep the refusal and replace its text with the true reason. Shape: `basedpyright <version> returns wrong import edits for a move to another folder (<one-line cause>; <link>). Rename in place with lsp_move_file, or move it by hand and run lsp_diagnostics on the importers`. No gap list (memory rule: name engine and link once).
- **Mixed (works for some layouts only):** treat as B unless the hook can tell the cases apart from facts the engine already has (a `pathKind` check, as in jdtls). Do not add a heuristic list of layouts.

### 3. Recording

Result goes into this design under "Spike S10 result" (facts, numbers, cause, outcome, version), with one line in `docs/project-context.md` D7 item 3. Raw JSON in `spikes/results/s10-py-move.json`, paths redacted. Diff scan for local paths and emails before any push.

### Decisions without the user
- The spike runs on a fixture, not a private repo: the cause is a server behavior, so a synthetic layout is enough, and no anonymous mode is needed. A real medium Python repo is added only as a final check if outcome A is chosen (a public one, pinned by commit, like in S7).
- The newest basedpyright is tried from a gitignored cache folder (`spikes/.cache/`); nothing is added to root dependencies.
- No new tool argument, no change to the tool schema budget.
- Only basedpyright is studied. pyright has no `willRenameFiles`; its message stays as it is.

### Spike S10 result (2026-12-03): outcome B, the server cannot

`spikes/s10-py-move.ts`, raw results in `spikes/results/s10-py-move.json`. basedpyright 1.40.2 (the newest on npm at the time).

1. **Layout:** flat, `src/` and namespace-package layouts give the same edit. A move to `lib/summ.py` renames only the last name (`mathx` to `summ`) in 6 places; the package path stays (`pkg.util.summ`). Import errors after applying it and moving the file: 5 (a same-folder rename leaves 1: the parent-relative `from ..util.mathx`).
2. **Request:** announcing the target folder with `didChangeWatchedFiles`, or having the target file on disk, changes nothing (same 6 edits).
3. **Version:** 1.40.2 is the latest release; no newer one to try.
4. **Settings:** not swept. The cause is in the code, not in a setting.
5. **Cause (read in the shipped `pyright-langserver.js`):** the `willRenameFiles` handler builds one edit kind. For each name in an import whose dotted prefix equals the old module name and whose last part equals the old last name, it writes the new last name. It never compares the old and new package, and it skips `__init__` files. So it can express a rename, not a move. No request or layout can change that.
6. **Cost of a fix:** not applicable. A fix needs groot to rewrite dotted paths itself, which the locked rule forbids.

### Decisions without the user
- Outcome B, by the rules above: no request, layout or version gives right edits, so the refusal stays.
- The refusal names the engine and the one-line cause with one link, but no version (the hook is a plain function; a version in the text would break the golden on every upgrade). Deviation from the proposal's "server version" wish; the cause lines in the hook comment record 1.40.2.
- `docs/project-context.md` D7 item 3 gets one result line.

## Risks / Trade-offs

- [The server never returns full-path edits] -> outcome B costs only a text change.
- [A fix works only on a newer server than users have] -> version check in the engine, refusal text names the minimum.
- [A request trick works but is fragile] -> require the diagnostics check (question 5) on all three layouts before choosing A; otherwise B.
- [Scope grows into rewriting imports ourselves] -> out of scope by the locked rule: no Python-only workaround in tool or core code.
