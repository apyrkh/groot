---
name: dev-ship
description: Ship a groot-mcp change or small fix after a clean review. Archives the OpenSpec change, pushes the branch, opens the pull request, waits for CI, and merges when CI is green. Use after /dev-review says "Clean".
---

Ship reviewed work.

**Input:** `$ARGUMENTS` is an optional change name.

**Merge rule:** the user approved auto-merge. Merge only when both hold:

- the review is "Clean";
- CI is green, or there is no CI yet and `bun run check` passes.

Never push to `main` directly.

## 1. Check the state

- You are on the item's branch or a `fix-` branch.
- There are no uncommitted files.
- The review is clean. Either your brief says so, or the user called you after a clean `/dev-review`.
- `bun run check` passes.
- An `origin` remote exists.

If any of these fails, stop and report.

## 2. Close the change (skip for a small fix)

1. Invoke `openspec-archive-change`. Do not ask anyone: proceed, and choose "Sync now". The archive marks the item as done.
2. If commands, usage or the status changed, update `README.md` and `CLAUDE.md`. Keep both short.
3. Commit: `Archive <change>`.

## 3. Pull request and merge

1. `git push -u origin <branch>`
2. `gh pr create --base main`
   - **Title:** the item name and what it delivers.
   - **Body:**
     - what was built;
     - how it was checked;
     - what differs from the plan;
     - the "Decisions without the user" from `design.md`.
3. `gh pr checks --watch`. If CI fails, do not merge. Report the failing job and its key log lines.
4. `gh pr merge --squash --delete-branch`, then `git switch main && git pull`.

## 4. Report

- **Verdict:** "Merged" with the link, or "Not shipped" and why.
- **CI:** the result.
