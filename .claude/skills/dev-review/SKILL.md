---
name: dev-review
description: Review a finished groot-mcp change or small fix, fix small problems, and give a verdict (clean or not ready). Does not push or merge; /dev-ship does that. Use when all tasks of a change are ticked, or for a finished small fix.
---

Review the work, fix small problems yourself, and give a verdict. Never push or merge.

**Input:** `$ARGUMENTS` is an optional change name.

## 1. Find the target

- The branch names the target. A branch named like a change is that change. A `fix-` branch is a small fix.
- If you are on `main`, stop and report.
- If there are uncommitted files you did not make, stop and report. Do not commit them.

## 2. Check

- **Commands.** Run `bun run check` and `openspec validate <change> --strict`.
- **Tasks.** All tasks are ticked, and `tasks.md` has no `BLOCKED:` line.
- **Done when.** The item's "Done when" in `docs/project-context.md` A8 holds. Each scenario in the change's `specs/` has a test or a check you do now.
- **Scope.** Everything in the diff against `main` belongs to a task. Nothing from Part B was built. No locked decision (§1) changed.
- **Rules.** The rules in `CLAUDE.md` hold.
- **Edge cases.** Check the A5 cases that this change touches.
- **Quality.** No plain bugs, dead code, or unclear names.

For a small fix, check only the fix, its test and `bun run check`.

In a second review, check only the fixed findings and run `bun run check` again.

## 3. Fix small problems yourself

A problem is small when the fix is clear and local, and it changes no behaviour that a spec describes. Fix these and commit them as `Review fixes`.

Everything else is a finding. Do not fix findings.

## 4. Report

- **Verdict:** "Clean" (ready for `/dev-ship`) or "Not ready".
- **Findings:** most serious first, each with `file:line` and how to see it.
- **Small fixes:** the ones you made.
- **Check by hand:** numbered steps, for example an MCP call and the output to expect.
- **Not checked:** each item with the reason.

A subagent cannot talk to the user. It puts its questions in this report.
