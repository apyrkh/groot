# Proposal

## Why

`def` and `brief` take several names in one call, so agents expect the other reading commands to take them too. On 2026-12-15, in the second usage project, an Opus worker ran `groot refs FrameCounter hasFrameFlag` and got the error "groot refs takes one name". It was the only failed groot call of the sprint. The owner wants one rule for every reading command with a name, not a list of exceptions.

## What Changes

- `groot refs`, `groot impl` and `groot hover` take several names: `<name> [<place>] [<name> [<place>] …]`. The arguments are read as `def` reads them: a place by its text belongs to the name before it.
- Each name gets its own answer, in order, joined as `def` joins answers, with one language server start. A failed name prints its error; the other names are still answered. Exit codes follow `def` with several names.
- Every flag applies to every name. `--offset` with several names is a usage error, and the error names the command used.
- **BREAKING:** a bare file name after a name (`groot refs load a.ts`) is now a second name, as in `def`. When no symbol has that name and the file exists, the error says to write `./a.ts`.
- Only `rename` stays a one-name command (it writes, and it already has two names: old and new).
- `groot --help` and the README show the several-names form. The instructions block stays as it is: the agent already guessed the form without a hint, and the block has a token budget.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shell-command`: the command lines of `refs`, `impl` and `hover`; a new requirement "Several names in refs, impl and hover"; "One name for the one-target commands" keeps only `rename`.

## Impact

- `src/shell/shell.ts` (the `refs`, `impl`, `hover` cases, `ONE_TARGET`, the `one` helper), `src/shell/format.ts` (`HELP`, `offsetWithSeveralNames`), `README.md`.
- Tests: `test/shell/resolve.test.ts` and the help golden, if one locks these lines.
- `docs/project-context.md`: a new D11 item 7 for this change.
