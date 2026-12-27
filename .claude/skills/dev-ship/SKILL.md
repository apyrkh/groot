---
name: dev-ship
description: Review and ship a finished groot change or small fix. Checks it against its OpenSpec change and with the code-review skill, fixes small problems, then archives the change, opens the pull request and merges when CI is green.
---

Review the finished work on the current branch, then ship it.

## Review

Run the built-in `code-review` skill on the branch.

- Choose the level by size and risk: `low` for small fixes, higher for core changes such as `lsp-core`, `document-sync` and `lsp-rename`.
- Never use `max` or `ultra`.

Check the work against its OpenSpec change:

- `openspec validate <change> --strict` passes;
- all tasks are ticked, and there is no `BLOCKED:` line;
- every spec scenario has proof in the code or tests;
- the item's "Done when" in the current build order in `docs/project-context.md` holds;
- the A5 edge cases (`docs/history/v0.1.md`) that the change touches are handled;
- the `CLAUDE.md` rules hold;
- the diff stays in scope: nothing from Part B, and no locked decision changed.

Fix small, local problems yourself. If real problems are left, stop and report "Not shipped" with the findings.

## Ship

1. Run `openspec-archive-change` and sync the specs. All tasks are ticked, so proceed without asking. The archive marks the item done. Skip this step for a small fix.
2. Open a PR to `main`. In the body, list the "Decisions without the user" from `design.md`.
3. Squash-merge once CI is green. This is pre-approved.

Never push to `main` directly.
