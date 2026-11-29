---
name: dev-build
description: Propose, build or continue a groot-mcp build-order item (the current build order in docs/project-context.md) through the OpenSpec skills, or make a small fix.
---

Start or continue a build-order item from the current build order in `docs/project-context.md`, or make a small fix. The OpenSpec skills do the work. This skill adds the groot rules.

## Which skill

- **New item:** run `openspec-propose`. The change name is the item name, and the goal is the item line in the current build order plus the sections it points to. Then stop: the user approves with "go". Write no code before it.
- **Approved change:** run `openspec-apply-change`.
- **Feedback, or the plan turns out wrong:** run `openspec-update-change`.
- **Unclear idea or question:** run `openspec-explore`.
- **Small fix:** no OpenSpec change needed.

## groot rules

- **Branches.** Work on a branch named like the item, or `fix-<name>` for a small fix.
- **Decisions.** Write the choices you make inside the locked decisions under "Decisions without the user" in `design.md`.
- **Blockers.** A real blocker means one of these:
  - a locked decision or the scope would change;
  - it needs accounts, secrets or publishing;
  - you are truly stuck.

  For a real blocker, add `BLOCKED: <question + recommendation>` at the top of `tasks.md`, commit, and stop.
