## 1. Core and provider

- [x] 1.1 Split `lsp_workspace_symbol` into a core search that returns entries (with the declaration line text) and the formatter; verify all existing workspace-symbol tests and goldens pass unchanged
- [x] 1.2 Add the optional provider hook `symbolTier` and the TS implementation (spec-file rule, `export` at line start, members tier 2); verify with unit tests on entries from both rules and a provider without the hook (all tier 2)

## 2. Shell command

- [x] 2.1 Fixtures `shell` and `plain-js` (with `jsconfig.json`) with the cases from design.md; verify `bun test test/fixtures.test.ts` and that the `monorepo` goldens do not move
- [x] 2.2 Flags: every `-x` is a flag, per-command allow list, `--offset`/`--limit` on `refs`, `--version`; verify tests for `-n`, `--dryrun`, `--offset=N` and a non-integer value
- [x] 2.3 Name resolution on the structured search: file without line (declarations, else the matches the server resolves; several definitions list, exit 2); verify the comment-before-declaration and used-not-declared tests
- [x] 2.4 Ranking, the 5-line list with the count line, no pick for any command (user decision 1); verify list golden tests for one-exported-one-local (`HonoRequest`, exported first), two exported, many matches with the count line, only-tests and rename-with-test-match (nothing written)
- [x] 2.5 `groot mv` over `lsp_move_file` with `--dry-run`; verify a move with two importers and one refusal (exit 1, nothing written)
- [x] 2.6 One error line: logger off unless `GROOT_LOG`, typed paths in errors, file check before the call; verify `outline nope.ts` prints exactly `groot: file not found: nope.ts`
- [x] 2.7 Help text (at most 25 lines, one example per command, the `x=N` → `--x=N` line); verify by golden

## 3. Instructions block and install

- [x] 3.1 Block source and `renderShellInstructions()` in `src/guide.ts`, `groot instructions`, generated `skills/groot/shell-instructions.md`, README copy; the block shape of the user decision of 2026-12-04 (intro line, one `` `example` - description `` line per form, exit 2 line, `groot --help` last); verify sync test, shape test and budget test (at most 350 tokens; the block is 342)
- [x] 3.2 README: "Shell command" section after "Quick start" with the global install, the `npx`/`bunx` forms and their cost, and the block; verify README sync test
- [x] 3.3 Pack and install globally into an empty prefix; verify `groot --version` and `groot --help` exit 0 and `npm pack --dry-run` lists `skills/groot/shell-instructions.md`

## 4. Measure and record

- [x] 4.1 Speed script in `bench/` (repo from an env var, 5 runs per command, new process each, medians only); run it on the user's large private TS repo; verify the output has numbers and a file count and no name or path
- [x] 4.2 Record in `docs/project-context.md` under D9 item 3: speed numbers, the plain JS result (with and without `jsconfig.json`; the fix is `fix-plain-js-scope`, later), the bin name check; verify no local path or private name in the diff
- [ ] 4.3 `bun run verify` green; MCP goldens unchanged (`git diff --stat test/tools/golden` empty)
