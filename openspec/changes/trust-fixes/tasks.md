## 0. Start

- [x] 0.1 Rebase on `main` after `shell-only` is merged; check that `src/cli.ts`, `src/mcp/` and `src/shell/split.ts` are gone and that the spec deltas here still apply to the specs as `shell-only` left them (`openspec validate trust-fixes --strict` passes).

## 1. Fixtures (each test fails before its part is built)

- [x] 1.1 Worktree fixture helper in `test/fixture-helpers.ts`: a main checkout with a real `.git/` folder, a workspace package `@acme/domain` (`homeTitle` on line 5), an app that imports it, `node_modules/@acme/domain` linked in the main checkout only, and a worktree copy at `.claude/worktrees/x` with a `.git` file (`gitdir: <main>/.git/worktrees/x`) and `<main>/.git/worktrees/x/commondir` (`../..`). No git binary needed. `packages/domain/package.json` exports `./src/home.ts` directly (a barrel re-export is its own match on typescript-language-server). Verify: `groot def homeTitle` from the worktree lists two matches on `main` today.
- [x] 1.2 Fixture `test/fixtures/members`: `hiddenIds` as a top-level function in `src/a.ts`; interface properties, a class method, a type-literal property and an enum member in `src/b.ts`; a second file with a namespace function for the "not a member" case. Verify: `groot def hiddenIds` lists today.
- [x] 1.3 Fixture `test/fixtures/test-config`: `tsconfig.json` (`types: []`, tests excluded), `tsconfig.test.json` (extends it, `types: ["runner"]`, a `paths` entry, includes `test`), a small `types/runner` (found through `typeRoots`; a `node_modules` folder is not committed) that declares the runner's global `check`, and a test file that uses it (callback parameter without a type) and imports a type through `paths` (type-only, so `bun test` can load the file). Verify: `groot check test/a.test.ts` gives `TS2307`, `TS2304` and `TS7006` today on both engines, and `tsc -p tsconfig.test.json` is clean.

## 2. A. same-symbol-once

- [x] 2.1 Core helper in `src/core/` that returns the main checkout of a linked worktree root (reads `<root>/.git` and `commondir` through the tool context), else undefined. Unit tests: plain checkout, worktree, broken `.git` file, common dir not named `.git`.
- [x] 2.2 In `searchWorkspaceSymbols`, drop a match outside the root and inside the main checkout when a match with the same name and line exists in the twin file inside the root; keep `twins` (worktree file → dropped path) in `SymbolSearch`; `total` counts it out. Verify: `groot symbols homeTitle` in the worktree fixture prints one line on tsgo and ts-ls.
- [x] 2.3 `refs` and `brief`: when the resolved file has a twin, the shell passes it (`twin`); `searchReferences` also asks at the twin and keeps its answers inside the root. Verify: in the worktree fixture, both engines, `refs homeTitle` lists the worktree app's uses and no main checkout file; `brief` counts them.
- [x] 2.4 `rename` refuses with the `not renamed:` error when the target has a twin (exit 1, nothing written, also with `--dry-run`); wording in `src/shell/format.ts`. Verify: the refusal with files unchanged; `rename page render` in the same worktree (no twin) works; with a `node_modules` link inside the worktree, `refs` lists the app's uses and `rename homeTitle` works.

## 3. B. declaration-first

- [x] 3.1 `SymbolMatch` gets `member` (kind 6, 7, 8 or 22) and `topLevel` (not a member, no container); `Candidate` carries them. Verify: a unit test on the members fixture data.
- [x] 3.2 Rule in `resolveName` and `resolveInFile`: one top-level candidate plus only members, search not cut → resolve to it and return the members; not for `rename` and `impl`. Verify: `groot def hiddenIds` answers with exit 0; `rename` and `impl` still list (exit 2); two top-level matches and the namespace case still list.
- [x] 3.3 Note line formatter in `src/shell/format.ts` (`also members:` / `also a member:`, at most 3 by rank, `+N more → groot symbols <name>`, user's flags kept). Verify: goldens for `def`, `refs --no-snippets`, `brief`, `hover`, and the 5-member case.

## 4. C. check-test-config

- [x] 4.1 TS provider: the owner rule (nearest `tsconfig.json` does not own the file, an unlinked sibling `TEST_CONFIG` config exists), reusing `compile().owns` and `TEST_CONFIG`. Unit tests on `sep-tests` and the new fixture, plus a folder where `tsconfig.json` references the test config (rule does not apply).
- [x] 4.2 ts-ls engine (`tsserverDiagnostics`, `tsserverMayLag`): for such a file, run `<ts dir>/bin/tsc -p <config> --showConfig` through `runtime.spawn`, `openExternalProject` once per config per server (`projectFileName` = config path, absolute files, the printed options), then send the diagnostics and `projectInfo` requests with `projectFileName`. Verify: integration test on ts-ls: the fixture's test file is clean; a `TS2322` added to it is reported alone; the `paths` import resolves.
- [x] 4.3 The `not checked` result: one optional field on the diagnostics result, filled by the TS engine on tsgo and on any ts-ls failure; the diagnostics tool and formatter print `<path> — not checked` plus the reason line, keep the file out of `clean:`, and do not count it for exit 1 or 3. Verify: integration test with the fixture as a TS 7 workspace (`copyFixture(…, { ts7: true })`): the section and exit 0; a formatter golden.
- [x] 4.4 `groot check src/lib.ts test/a.test.ts` checks `src/lib.ts` as before on both engines. Verify: in the same integration test.

## 5. D. small-traps

- [x] 5.1 Body soft cap in `src/tools/format/body.ts` (`BODY_SOFT_LINES = 20`: whole up to 80 lines, else 60 and the cut line). Verify: new goldens for a 65-line and an 81-line function; the four body-cap goldens (`fmt-definition-body-cap*`, `fmt-brief-body-cap`, `at-format`) get inputs over 80 lines so they still show a cut.
- [x] 5.2 `grep` hint: regex pattern with `\|` and no hits → the note line with the ready command (`\|` → `|`, paths and flags kept). Verify: goldens for the no-hit case, a `\|\|` case with hits (no hint) and `-F` (no hint).
- [x] 5.3 Foreign flags: one table in `src/shell/format.ts`, used in `parseArgv`; `grep --no-tests` and `def --body` accepted. Verify: shell tests for `--include=*.ts`, `--exclude '*.test.ts'`, `-g '!*.test.*'`, `--glob` (exit 1), `--no-tests` and `def --body` (same answer as without), `--tests --no-tests` (error), and an unknown flag that keeps the old error.

## 6. Finish

- [x] 6.1 `skills/groot/shell-instructions.md` and the help text: no change needed unless a test says so; check that `groot --help` still matches its golden.
- [x] 6.2 `FORCE_COLOR=1 bun run verify` is green.
- [x] 6.3 Dogfood on this repo from `dist/groot.js`: `def`, `refs`, `check` on a test file, `grep` with `\|`; stop the language servers started.
