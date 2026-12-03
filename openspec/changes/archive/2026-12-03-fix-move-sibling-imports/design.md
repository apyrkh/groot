## Context

`planAndWrite` (`src/tools/move-file.ts`) asks `workspace/willRenameFiles`, plans the writes, then calls `findMentions` with `mentionPattern(root, from, to)`. When no file has an edit (`noEdits`) and some line outside the moved file matches, a real move is refused (`move-file.ts:333-354`).

`mentionPattern` (`move-file.ts:57-68`):
- name changes, or the file is at the root: the old name alone (`math`);
- pure move (same name, other folder): `<parent>[./]<name>` (`util/math`, `util.math`).

The pure-move form misses every import that resolves through the old folder without naming it. Such an import can only come from inside the old folder: from outside, a relative or absolute path must pass through the folder name. Confirmed with a throwaway fake-server test (not committed): sibling `./math`, child `../math`, `from .math import add`, `from . import math` with a `null` answer gave `Moved src/util/math.fake → src/lib/math.fake: 0 edits (applied)`.

Java: a class in the same package uses `MathX` with no import at all. After a pure move those uses need a new import; with a `null` answer they break the same way. The fix covers them too.

## Goals / Non-Goals

**Goals:** close the hole in the "no edit" refusal for pure moves, in every language, with no import syntax in groot.

**Non-Goals:** path aliases into the old folder; partial server edits; groot-made import edits; changing the success output.

## Decisions

1. **Bare name, scoped to the old folder subtree.** On a pure move with no edit, files under `dirname(from)` are searched with `<parent>[./]<name>` OR `<name>` as a whole word; other files keep the narrow form. Language-neutral: it relies only on "a path that skips the folder name starts inside the folder". No list of import forms, no folder names.
   - Alternative: a regex for relative forms (`./name`, `../name`, `.name`). Rejected: it is import syntax in tool code, misses `from . import math` and Java same-package uses, and still matches `./math` of other folders repo-wide (false refusals for common names like `./index`, `./types`).
   - Alternative: the bare name repo-wide. Rejected: many false refusals for common names.
2. **Only when the server returned no edit.** `noEdits` is known before the mention search, so only then is the wider search used. With edits, the mentions list stays as today (no noise from `math.add(...)` lines in siblings; the "Pure move in Java" scenario stays true).
3. **Dry run included.** A 0-edit dry run uses the same search, so its list is a preview of the refusal (as the spec already says for the refusal).
4. **No change in `findMentions` (simpler than first planned).** The first plan added a `near` field to `MentionPattern`. Instead, `move-file.ts` gets one pure helper, `noEditSearch(root, from, to)`: on a pure move it returns the name-alone pattern for the one scan, and a filter that keeps a line when it is in a file under the old folder (not the moved file) or holds the `mentionPattern` form. The name-alone pattern matches every line the folder form matches, so the filter gives exactly the union. Undefined when `mentionPattern` already uses the name alone. One scan, no change in core code.

## Decisions without the user

- Decisions 1-4 above (4 replaces the planned `near` field: less code, same behaviour). They change no locked decision and no output format.
- False refusals are possible: a file in the old folder uses the word `math` for something else, and the server truly had nothing to update. The error lists the lines, so the agent can judge and move by hand. Refusing is the safer side (locked rule: all-or-nothing).

## Review leftovers of #57

- **(a) Dependents searched by the bare file name make the first real move often refuse (`not searched`), so agents need 2 calls.** Leave out. It is a cost question, not a safety hole; fix only with evidence (A/B transcripts), as its own small fix.
- **(b) Shared error texts say "symbol" / "rename" for a move.** Leave out of this change; do it together with (c) as one small text fix (`fix-move-texts`), with golden updates.
- **(c) A folder-removal failure in the rollback still reports the file as deleted.** Leave out; same small fix as (b). It is wording on a rare failure path, not a data risk.

## Risks

- A large old folder with many uses of the name: only scanned when the server returned no edit, and the scan already reads those files today (`contains` pre-filter). No extra cost.
