---
name: dev-start
description: Start or continue groot-mcp development work. Takes an optional build-order item, change name or free-text task. With no argument it continues the open change or proposes the next item. Turns an item of docs/project-context.md into an OpenSpec change and implements it.
---

Start or continue work.

**Input:** `$ARGUMENTS` is optional: a build-order item, a change name, or a short task in plain words.

**Where things live:**

- **What to build:** `docs/project-context.md`. A8 has the build order, Part A the details.
- **How to build it:** the OpenSpec change `openspec/changes/<item>/`, on a branch with the same name.
- **Small fixes:** a branch `fix-<short-name>`, with no change.

## 1. Look at the state

Run `./scripts/dev-status.sh`.

## 2. Decide

| Input | State | Do |
|---|---|---|
| An item | Its branch exists | **Continue** it |
| An item | No branch | **Propose** it |
| Nothing | One item in progress | **Continue** it |
| Nothing | Nothing in progress | **Propose** the `next:` item. Ask first, unless the orchestrator sent you |
| A small fix (bug, typo, wording) | Any | **Small fix** |
| Part of the open change | Open change | Fold it in with `openspec-update-change`, then **continue** |
| New scope (not in Part A) | Any | **Stop.** It needs the user |
| A question or unclear idea | Any | Invoke `openspec-explore`. Write no code |

## Propose an item

1. If there are uncommitted files, stop and report.
2. Run `git switch main`, then `git pull` if there is a remote, then `git switch -c <item>`.
3. Read `docs/project-context.md`: §1, the item's line in A8, and the Part A sections it points to.
4. Invoke `openspec-propose` with the change name `<item>`. Give it the item line as the goal.
5. Run `openspec validate <item> --strict` and fix what it reports.
6. Commit: `Propose <item>`.
7. **Stop and report.** Write no code. The report has:
   - what the change builds, in two or three sentences;
   - the main design choices;
   - the task groups;
   - open questions;
   - this last line: **Review the proposal in `openspec/changes/<item>/`. Write "go" when approved.**

To revise after feedback: `openspec-update-change`, validate, commit, report again.

## Continue a change

1. **Approval.** You need the user's "go" before any code. A change with ticked tasks already has it.
2. Be on the item's branch. Never work on `main`.
3. If `tasks.md` has a `BLOCKED:` line and you were given the answer, remove the line and use the answer.
4. Invoke `openspec-apply-change` for the change. If you were given only a part of it, do only that part.
5. After each task group:
   - run `bun run check` and fix failures;
   - do the group's "Verify …" task;
   - commit.
6. Stop when your tasks are ticked. If all tasks are done, say it is ready for `/dev-review`.

If the plan turns out to be wrong while coding, do not improvise. Update the change with `openspec-update-change`. Report what changed and why, then go on.

## Small fix

1. If it belongs to the open change, stay on that branch. Otherwise run `git switch main` and `git switch -c fix-<short-name>`.
2. For a bug, write the failing test first.
3. Fix it. Run `bun run check`. Commit.

If the fix changes behaviour that a spec describes, it is not a small fix. Propose a change instead.

## Blockers

Solve it yourself first:

- **Technical:**
  - read the docs (context7);
  - search;
  - write a tiny experiment;
  - try a simpler design.
- **A design choice inside the locked decisions:** take the sensible default. Write it under "Decisions without the user" in the change's `design.md`.

It is a real blocker only when:

- a locked decision or the v0.1 scope would change;
- it needs an account, a secret, or publishing;
- it still fails after two serious attempts.

For a real blocker:

1. Add one line under the title of `tasks.md`: `BLOCKED: <the question, with options and your recommendation>`.
2. Commit it, stop, and report.

## When a subagent runs this skill

You cannot talk to the user.

- Where this skill says "ask" or "stop", end and put the question in your report.
- Do only the part you were given.
- Without "go" in your brief, write no code.

End with a short report:

- what you did;
- the `bun run check` result;
- decisions you took;
- what is not done;
- blockers.
