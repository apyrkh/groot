# Proposal

## Why

Old text gives agents wrong orders. A spec tells them to write spike results into a section that has moved, another says the version is 0.9.0, a third points to a spec that does not exist. The code calls its operations by the names of MCP tools that are gone (`lsp_references`), so a reader must know two names for each command. 123 files of finished spikes show up in each search. The versions 0.10.0 to 0.14.0 have no git tag.

This is D12 item 5, second of two changes. It needs `one-shot-cleanup` merged first. What a user of groot sees does not change.

## What Changes

- The operations get the names of the commands: `refs`, `def`, `hover`, `brief`, `symbols`, `check`, `rename`, `mv`, `status`.
- Name lookup moves out of `shell.ts` (1,274 lines) into its own file. A dead member of the language provider goes.
- `spikes/` is deleted. The setup of the benchmark clones moves to `bench/`.
- The spec `engine-spikes` is deleted; `release`, `project-tooling`, `benchmark` and `symbol-brief` are corrected.
- CI uses the current versions of two GitHub actions and states its read-only permission.
- After the merge: git tags for the six published versions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `engine-spikes`: deleted.
- `release`: no version number.
- `project-tooling`: what `verify` runs.
- `benchmark`: where the clones are; the flow no longer repeats a call.
- `symbol-brief`, `tool-core`: the operation names.
- `ts-provider`, `shell-command`: which files in build folders are skipped, as it is since `honest-answers-2`.

## Impact

- Code: `src/tools/`, `src/shell/`, `src/providers/`, `bench/`, `.github/workflows/ci.yml`, `.gitignore`.
- Tests: about 290 mentions of old names; `test/bench/s17-read-classify.test.ts` goes with the spike that it tests.
- Someone with clones in `spikes/.cache` moves that folder to `bench/.cache`.
