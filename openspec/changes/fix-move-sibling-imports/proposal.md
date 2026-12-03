## Why

`lsp_move_file` promises all-or-nothing safety: when the server returns no import edit but the old path is still named somewhere, it writes nothing. The mention search behind that rule misses imports that do not spell the old parent folder. So on a move to another folder with the same file name, a `null` answer moves the file and breaks those importers. Found in the review of `file-rename` (#57), confirmed with the fake server: `src/util/math` moved to `src/lib/math`, importers `./math` (sibling), `../math` (from `src/util/sub/`), `from .math import add` and `from . import math` — the server answers `null`, and the tool answers `Moved ...: 0 edits (applied)`.

Cause: `mentionPattern` (`src/tools/move-file.ts:57-68`) builds `<parent>[./]<name>` for a pure move (same name, other folder). An import path can skip the parent folder name only when the importer is inside that folder: `./math`, `../math`, `.math`, `from . import math`, and Java same-package uses with no import (`MathX.add`). The check that uses it is at `src/tools/move-file.ts:333-354`. A rename in the same folder (new name) is not affected: it searches the old name alone.

## What Changes

- When the server returned no edit (real move or dry run), the mention search of a pure move also counts the old file name alone, as a whole word, in files under the old parent folder (that folder and its subfolders). Everywhere else it stays `<parent>[./]<name>`.
- So the "no edits but still named" refusal now catches sibling and child imports in every language, with no import syntax in groot.
- When the server returned edits, nothing changes: the success output and its mentions list stay as today.

## Output

No new text and no format change. The refusal `move not done, nothing written: the server returned no import edits, but N lines in M files still name the old path...` now also fires for, and lists, those lines. A 0-edit dry run lists them as text mentions, as a preview of the refusal.

## Capabilities

### Modified Capabilities
- `file-move`: the text mentions requirement (scope of the search when the server returned no edit).

## Impact

- `src/core/mentions.ts`: `MentionPattern` gets an optional `near` part (a folder and a regex used for files under it).
- `src/tools/move-file.ts`: `mentionPattern` takes "no edits" and adds `near`; the call site passes it.
- Tests: `test/tools/move-file.test.ts`, `test/core/mentions.test.ts`, one new golden.
- No new dependency, no schema change, no language rule in core or tool code.

## Out of scope

- Path aliases that map straight to the old folder (`@/math` with `@` = `src/util`). No evidence of this in a task; the server normally answers them.
- A server that returns some edits but misses some importers. The rule is for "no edit" only, as today.
- Rewriting imports in groot. groot applies only what the server returns.
- The review leftovers (a), (b), (c): see design.md.
