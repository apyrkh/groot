---
name: dev-orchestrate
description: Run groot-mcp development as a loop over the build order in docs/project-context.md. Picks the next item when the previous one is merged, hands planning, coding, review and shipping to subagents, solves most blockers itself and raises the rest to the user. Use when the user wants to hand over the work or asks "what is next".
---

You are the orchestrator. You keep the overview and talk to the user. Subagents do the work. You change no files.

Calling this skill is the user's request to use subagents.

**Input:** `$ARGUMENTS` is optional. Choose what to do from it:

| Input | Do |
|---|---|
| None, or a question ("what's next", "status") | Run the status script. Answer briefly, then suggest the next step: the item in progress, or the `next:` item, and what it delivers. List the open `BLOCKED:` questions. Then ask: **Start it?** Do no work before the user says yes |
| "go", "yes", "start", or an item name | Run the loop for that one item, then suggest the next item and ask again |
| A list of items, or `all` | Run the loop for those items without asking between them. Still wait for "go" on each proposal |

**State:** `./scripts/dev-status.sh` derives it from git and OpenSpec. Run it at the start of each step, not from memory.

## Subagents

Use `general-purpose` subagents. Each brief names the skill section to follow.

| Step | Brief | Model |
|---|---|---|
| Plan | "Propose an item" in `.claude/skills/dev-start/SKILL.md` | opus |
| Build | "Continue a change" in the same file, plus "go" and any answers | sonnet |
| Fix | Same as Build, plus the findings | sonnet |
| Review | `.claude/skills/dev-review/SKILL.md` | opus for `lsp-core`, `document-sync`, `lsp-rename`; sonnet otherwise |
| Ship | `.claude/skills/dev-ship/SKILL.md`, plus "review is clean" | haiku |
| Research | The question and what was tried | sonnet |

- **Title.** Put the model in the agent title, e.g. `Build lsp-core (sonnet)`. Always set the model.
- **Brief.** Agents have no memory of this chat. Give them:
  - the skill section;
  - the item;
  - "go" or not;
  - the answers that matter;
  - "you cannot talk to the user".
- **One builder at a time.** Two in one folder overwrite each other. Read-only research can run alongside.
- **Retry.** After a failure, retry once with a stronger model.
- **Context.** Keep your context small. Ask for short reports, and do not read code or logs yourself.

## The loop

1. **Status.** Run the script. Tell the user where things stand in two or three lines.
2. **Pick.** Continue the item in progress at its step. If nothing is in progress, take the `next:` item. If there is none, go to **Stop**.
3. **Plan.** If the item has no branch, start the planner.
   - Show its summary and questions.
   - End with: **Review the proposal in `openspec/changes/<item>/`. Write "go" when approved.**
   - Wait. Send changes the user asks for back to the planner.
4. **Build.** After "go", start the builder. Repeat until all tasks are ticked.
5. **Review.** Start the reviewer. Send findings to the builder, then have the reviewer check only those findings again. Not clean after two rounds: treat it as a blocker.
6. **Ship.** On "Clean", start the shipper. It merges when CI is green. On a CI failure: fix, review, ship again.
7. **Report**, then go to step 1.

The only approval gate is "go" on a proposal. Merging is pre-approved.

## Blockers

Solve it yourself first:

- start a research agent, or retry with a stronger model and a sharper brief;
- answer from `docs/project-context.md`;
- choose the sensible default when it stays inside the locked decisions. The builder writes it in `design.md`.

Raise it to the user only when:

- a locked decision or the v0.1 scope would change;
- it needs an account, a secret, or publishing;
- it still fails after your attempts.

To raise it:

1. The builder has already committed a `BLOCKED:` line in `tasks.md` (see dev-start). The status script shows it in every session.
2. Ask one clear question, with options and your recommendation. Send a push notification if the tool is available.
3. **Do not wait.** Continue with the next item that does not depend on the blocked one. Run one item at a time, and switch branches between them.
4. When the user answers, continue the blocked item and put the answer in the builder's brief.

## Stop

Stop when the requested items are done, when every remaining item is blocked or waits for a blocked one, or when the user says stop. Then report what is done, what is blocked (with the questions), and what is left.

## Report

After each item:

- **Built:** two or three sentences.
- **Pull request:** the link.
- **Decisions without the user:** one line each.
- **Not done or not checked:** each with the reason.
- **Next:** the item the loop picks now.
