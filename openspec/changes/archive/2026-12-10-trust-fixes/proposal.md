## Why

The usage scan of 2026-12-10 shows that agents leave groot quietly when it gives them trouble: they go back to `cat`, `sed` and `rg`. Four causes are concrete and fixable: a symbol listed twice from a git worktree (35 of 109 "several matches" lists), a declaration listed with same-named members (39 lists; agents chose the declaration 14 of 14 times), false errors of `groot check` on test files (9 of 36 check calls), and small traps (a body cut that hides only a few lines, `\|` in `grep`, flags from other tools). This is item 3 of D11 (`trust-fixes`).

## What Changes

- **`same-symbol-once`.** In a git worktree inside the main checkout (for example `.claude/worktrees/x`) with no own install, package imports resolve to the main checkout's copy. Reproduced on both engines: `groot def homeTitle` lists `packages/domain/src/home.ts:5` and `../../../packages/domain/src/home.ts:5`. The workspace symbol search drops the main checkout's copy when the worktree's copy of the same file has the same name on the same line. `symbols` and every name lookup get it. Found while reproducing: uses in the worktree bind to the main checkout's copy, so `refs` at the worktree's declaration misses them and `rename` would rename only half. So when such a copy was dropped for the target, `refs` and `brief` also ask at the dropped copy and keep its answers inside the worktree, and `rename` writes nothing and says why (exit 1).
- **`declaration-first`.** When the exact matches of a name are one top-level declaration and the rest are members (properties, methods, fields, enum members), `def`, `refs`, `brief` and `hover` answer for the declaration with exit 0 and add one note line with the members and their ready commands. Two or more non-members stay a list. `rename` and `impl` keep the list.
- **`check-test-config`.** A test file that only a sibling test config (`tsconfig.test.json`) includes gets false errors today (`TS2307` for the test runner module, then `TS7006`). For typescript-language-server (the diagnostics engine of every workspace below TypeScript 7), groot reads that config with the project's own `tsc --showConfig`, opens it in tsserver as an external project, and checks the file in that project. Tested on both paths: the false errors go away and a real error stays. tsgo (TypeScript 7 workspaces) has no such API: the file gets one `not checked` section that names the config, instead of the false errors.
- **`small-traps`.**
  - Body cut: a body is cut only when more than 20 lines would be hidden (at most 80 lines in one piece; above that, 60 lines and the cut line, as today). This holds for `def`, `brief --body` and `at`.
  - `grep` with `\|` and no hits: one note line says that `|` is the alternation here, with the ready command.
  - Flags of other tools: `--include`, `--exclude`, `-g`, `--glob` for `grep` get a specific error with the groot way, instead of `unknown flag …; run groot --help`. `grep --no-tests` and `def --body` ask for the default, so they are accepted.
  - Exit code 2 for a list stays (see design).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shell-command`: worktree copies in name lookup, `refs` and `rename`; "declaration first" (an exception in "Never guess"); foreign-flag answers; the `\|` hint of `grep`.
- `workspace-symbol`: the search drops the main checkout's copy of a worktree file; the match data says what is a member and what is top level.
- `read-tools`: the body cut rule of `lsp_definition` (shared by `brief --body` and `at`).
- `diagnostics`: a test file owned only by a sibling test config is checked with that config (typescript-language-server), or gets a `not checked` section (tsgo).

## Impact

- Code: `src/shell/shell.ts`, `src/shell/format.ts`, `src/shell/grep.ts`, `src/tools/workspace-symbol.ts`, `src/tools/format/body.ts`, `src/tools/diagnostics.ts`, `src/tools/format/diagnostics.ts`, `src/providers/ts/engines.ts`, `src/providers/ts/test-configs.ts` (or `owners.ts`), one new small core helper for git worktrees, the diagnostics result type in `src/lsp/` and `src/providers/types.ts`.
- Tests: new fixtures (worktree, function plus members, test config with a types package), goldens for the new notes, the four body-cap goldens move.
- No new dependency, no new flag, no config. Built after `shell-only`: shell command only.
