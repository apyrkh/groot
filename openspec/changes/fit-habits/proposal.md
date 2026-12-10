## Why

The usage scan of 2026-12-10 (D10 item 8) shows that groot covers about 11% of TS/JS navigation: agents keep `sed -n`, `rg "^export"`, `rg "describe(|it("` and `cat`, because groot has no good answer for these habits. An `at` inside a large component is cut before the asked line. This is item 4 of D11 (`fit-habits`), built after `trust-fixes`.

The guiding idea (owner, 2026-12-10): `sed` and `rg` are not the enemy. groot is for navigation: it finds the place and gives exact line ranges. The agent may then read exactly those lines with `sed -n`, or search inside one file with `rg`. What groot removes is the guess: a whole-file `cat` to find one function, `rg -A20` with a guessed length, `rg Name` that matches text and not the symbol, and listing exports and tests by hand.

## What Changes

- **`at-window`.** When the symbol around a line is longer than the body cap of `trust-fixes` (more than 80 lines), `groot at` prints the symbol's first line, then a numbered window of 20 lines before and after the asked line, widened to a whole inner block (a local value, an object, an array) of at most 80 lines that holds the line. Gaps are named as `… lines a-b`; the last one says how to ask for another place. No flag. The same holds for CSS, HTML and JSON places. A symbol of at most 80 lines is printed whole, as today. The goal is narrow: `at` no longer hides the asked line in a big symbol. It does not replace `sed -n`.
- **`outline-exports`.**
  - Top-level symbols that the file exports are marked `export` (or `export default`): from the `export` keyword, from local `export { a, b as c }` lists and from `export default <name>`. The TS provider reads this from the source; the language servers do not say it.
  - Re-exports (`export * from`, `export { a } from`, `export * as ns from`, `export type { T } from`) are entries of their own, as written. They are not followed into the target file.
  - **BREAKING** (output): the servers' own entries for export lists (tsgo) and `export default E` (ts-ls) go away; both engines give the same text.
  - `outline` takes several files (a shell glob gives them: `groot outline src/*.ts`). A folder is an error with a one-line hint to pass files. With several files the default depth is 1. One budget of 300 entry lines for the whole answer; when the next file does not fit, one honest last line names the files not shown.
  - `--exports`: only the exported entries and re-exports of each file; files without exports are counted in one line.
- **`outline-tests`.** The test calls of a file are entries: `describe`, `it`, `test`, `suite`, their `.only`, `.skip`, `.todo`, `.concurrent` forms, `test.describe` and `test.step`, and the hooks `beforeAll`, `beforeEach`, `afterAll`, `afterEach`. Each shows its range and its title as written: `7-9  it("adds an item")`. Without `--depth` they are listed at any depth. The data comes from the language servers, which already name these callbacks (`it("adds an item") callback`) on both engines; the TS provider only keeps and renames them. No new dependency. `groot at x.test.ts:<line>` already answers with the enclosing test; it now names it the same way, and so does `groot grep`. `.each` tables are not in this change (see design).
- **`instructions-v2`.** A new instructions block that follows the guiding idea. Swap lines that remove a guess, in the agents' own words: a whole-file `cat` → `groot outline`, then read the lines; `rg -n X -A20 a.ts` → `groot def X`; `rg "^export" a.ts` → `groot outline a.ts --exports`; listing tests → `groot outline a.test.ts`; `rg Name src` for uses → `groot refs Name`. One line with the idea: every answer has line ranges; read exactly those lines, not the whole file. Every command stays (also `brief`, `hover`, `impl`), and three facts: output is already capped (no `| head`), tests are left out of `grep` unless `--tests`, `;` chains several commands. Within the 620-token budget. `--help` gets the new forms and the cap fact.
- **`line-ranges`.** An audit of every reading command on real runs: each answer gives `file:line` or a line range that the agent can pass straight to `sed -n A,Bp`. The answers that do not are fixed.
- **`bench`.** `bench/usage-scan.ts` gets three counts for the later rescan (whole-file reads of TS/JS files; range reads that follow a groot answer naming the same file; `rg`/`grep` over a folder with one bare identifier). Three leftovers are fixed: the double-counted `groot groot` calls in `bench/results/tokens.json`, chained groot calls in `bench/ab/stream.ts`, and the dead import of `spikes/s13-compare.ts`.
- Version 0.10.0 and release notes in `docs/project-context.md`, covering `trust-fixes` and `fit-habits` (0.9.0 is built, not published). The D11 item text follows the owner's decisions: keep `brief`, `hover` and `impl` in the block, and the guiding idea.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shell-command`: `at` window; `outline` with several files and `--exports`; help text.
- `outline`: export marks, re-export entries, the exports view, test entries with ranges, the depth rule for test entries.
- `ts-provider`: how the TS provider finds exports and test calls.
- `agent-guide`: the intro, the swap lines, the idea line and the fact lines of the block.
- `read-tools`: the body rule no longer covers `groot at` over the cap (it prints a window).
- `benchmark`: three new counts of the usage scan.

## Impact

- Code: `src/shell/at.ts`, `src/shell/shell.ts` (`atCommand`, the `outline` command), `src/shell/format.ts` (`formatAt`, `HELP`), `src/tools/outline.ts`, `src/tools/format/outline.ts`, `src/tools/format/shared.ts` (`symbolText`), `src/providers/types.ts` (one new optional hook), `src/providers/ts/outline.ts`, `src/providers/ts/index.ts`, `src/guide.ts`, `skills/groot/shell-instructions.md`, README, CLAUDE.md, `package.json`, `docs/project-context.md`, `bench/usage-scan*.ts`, `bench/ab/stream.ts`, `bench/results/tokens.json`, `spikes/`.
- Tests: goldens for `at` windows, the TS outline of exports and of tests on both engines, several-file outlines, the new block and help, the new scan counts.
- No new dependency, no config. One new flag (`--exports`).
