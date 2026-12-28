# Proposal

## Why

groot was once a server that lived for hours. Now each command starts, answers and ends. About 1,250 lines of `src/` still stop idle servers, count memory, promise a new start "in 10 s", or look for edits that a new server has read already. Each agent that reads this code pays for it, and some commands pay in time: a `rename` in 300 files takes 2.5 s, and 2.1 s of it is spent telling the server things that nobody asks it again.

This is D12 item 5, first of two changes. The second, `repo-tidy`, has the names, the spikes and the CI points.

## What Changes

- Removed, never had an effect in a command: idle stop, server cap, memory budget, `ps`, the list of running and stopped servers, the second set of limits and texts.
- After a server failed, a later name of the same command gets the same error. The text "groot tries a new start in 10 s" goes: groot never did.
- `check` no longer scans the project for late edits and no longer checks a file twice. In a root over 5,000 files it takes 0.15 s, not 0.41 s.
- `rename` and `mv` end after the write, and opening a file no longer checks all other open files on disk. 300 files: 0.35 s, not 2.5 s.
- `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` are no longer read. They had no effect on a command, and the README has not named them since 0.8.1 (`groot-mcp`).

Answers do not change, except two texts that were false: the promise above, and "until it restarts" in the note of an extra server that hangs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `lsp-lifecycle`: no idle stop and no server limits; a failed server stays failed; the real stop times.
- `server-status`: only what `groot status` prints.
- `document-sync`: the asked file is read again, the others are not checked; the limit is 200 files.
- `diagnostics`, `ts-provider`: one check per file, no scan for late edits; the real wait of 30 s.
- `rename`, `file-move`: no sync after the write.
- `extra-servers`, `tool-core`, `read-tools`, `workspace-symbol`, `project-tooling`: the limits and texts of a command only.

## Impact

- Code: `src/core/` (`registry.ts`, `budget.ts`, `status.ts`, `tool-core.ts`, `notes.ts`), `src/lsp/`, `src/runtime/`, `src/providers/`, `src/tools/`. About 1,250 lines fewer in `src/`, about 1,300 fewer in `test/`.
- No new dependency, no new command, no new flag.
- A later daemon would have to bring its own server management. The old code stays in git (tag `v0.14.0`).
