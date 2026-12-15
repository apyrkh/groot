# Tasks

## 1. Shell

- [x] 1.1 A shared loop for the reading commands (design decision 1): `nameGroups`, stray place error, `--offset` with several groups is a usage error, `named(…)` per group, `combine`; move `def` and `brief` onto it, with no change in their output (existing tests and goldens pass)
- [x] 1.2 `refs`, `impl` and `hover` on the shared loop, each with its per-target call as today (design decision 2); remove the `one` helper
- [x] 1.3 `offsetWithSeveralNames(cmd)` names the command; `ONE_TARGET` holds only `rename`
- [x] 1.4 `HELP` and the `COMMANDS` usage lines show `[<name> [<place>] …]` for `refs`, `impl`, `hover`; update the help golden if one locks them

## 2. Tests

- [x] 2.1 Shell tests on the fixture, one per scenario of "Several names in refs, impl and hover": two names for `refs`, `impl` and `hover` (hover by name and with a place in one call), a bare file name is a name with the `./` hint, an unknown name among others (exit 1), `--offset` with several names for `refs` and `impl`
- [x] 2.2 Rewrite the test "refs, impl, hover and rename take one name…" in `test/shell/resolve.test.ts`: only `rename` gets the one-name error; `groot rename load save a.ts --dry-run` with an existing `a.ts` still reads it as a place
- [x] 2.3 `bun run verify` is green

## 3. Docs and release

- [x] 3.1 README command lines for `refs`, `impl`, `hover`
- [x] 3.2 `docs/project-context.md`: D11 item 7 `several-names` marked built, the status line at the top, and "Release notes 0.12.0"
- [x] 3.3 Version 0.12.0 in `package.json`

## Workflow follow-up

- Review, archive, pull request and merge through `/dev-ship`.
- npm publish of 0.12.0 is the owner's step.
