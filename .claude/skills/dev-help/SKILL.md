---
name: dev-help
description: Show the groot-mcp status and the next step, or answer a question about working on this project (how to run, test, where things are). Use for "what is the status", "what next", "how do I ...".
allowed-tools: Bash(./scripts/dev-status.sh), Bash(openspec list:*), Bash(openspec status:*), Bash(git status:*), Bash(git log:*), Bash(gh pr list:*)
---

Help the developer find their place in the project. This skill is read-only. It never edits files and never starts work.

**Input:** `$ARGUMENTS` is an optional question.

## No question: show the status

1. Run `./scripts/dev-status.sh`.
2. Answer in at most 8 lines:
   - how many build-order items are done;
   - the item in progress, with its tasks and pull request;
   - each `BLOCKED:` line;
   - the next item;
   - whether there are uncommitted files.
3. End with one line, **Next step**, naming the skill to call:

| Situation | Next step |
|---|---|
| Nothing in progress | `/dev-orchestrate` (or `/dev-start` for one item) |
| Proposal waiting for "go" | Read `openspec/changes/<name>/`, then write "go" |
| An item is blocked | Answer the question, then `/dev-orchestrate` |
| Change with open tasks | `/dev-start` |
| All tasks ticked | `/dev-review`, then `/dev-ship` |

## With a question: answer from the project

Look in `CLAUDE.md` first, then `README.md`, then `docs/project-context.md`, then `openspec/`.

- Give the exact command or the file path. Keep it short.
- If the project does not answer the question, say so. Do not guess.
- If the question is really a request to change something, name the skill that does it.
