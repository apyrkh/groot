---
name: dev
description: Drive groot-mcp development over the current build order in docs/project-context.md (named at the top). Reports status and what is next, and runs items through proposal, build, review and ship with subagents. Use for "status", "what is next", or to hand over work.
---

Drive the build order. Invoking this skill is the user's request to use subagents.

## State

Derive it from git and OpenSpec each time, not from memory:

- **In progress:** a branch named like the item exists.
- **Done:** its change is archived in `openspec/changes/archive/` on `main`.
- **Blocked:** its `tasks.md` has a `BLOCKED:` line.
- **Next:** the first item of the current build order whose `needs` are all done.

## Gates

- Start only work the user agreed to.
- Every proposal needs the user's "go" before any code.
- Merging is pre-approved after a clean review and green CI.

## Subagents

- Delegate subtasks to appropriate subagents when reasonably needed, to optimize cost, speed, or main-thread context hygiene.
- Include the target model in the subagent title, e.g. `Build lsp-core (sonnet)`.
- A subagent follows the matching skill: `dev-build` (propose, build, fix) or `dev-ship` (review, ship). Run `dev-ship` in a fresh subagent, not the one that built the change, so the review gets fresh eyes.
- Only one subagent writes in the repo at a time.

## Blockers

Solve most of them yourself. Raise one to the user only when:

- a locked decision or the scope would change;
- it needs accounts, secrets or publishing;
- you are truly stuck.

Then continue with work that does not depend on it.
