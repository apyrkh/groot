## Why

The usage scan of 2026-12-10 (D10 item 8) shows that groot covers about 11% of TS/JS navigation: agents keep `sed -n`, `rg "^export"`, `rg "describe(|it("` and `cat`, because groot has no good answer for these habits. Mid-file windows outnumber `groot at` about 60 to 1, and an `at` inside a large component is cut before the asked line. This is item 4 of D11 (`fit-habits`), built after `trust-fixes`.

## What Changes

- **`at-window`.** When the symbol around a line is longer than the body cap of `trust-fixes` (more than 80 lines), `groot at` prints the symbol's first line, then a numbered window of 20 lines before and after the asked line, widened to a whole inner block (a local value, an object, an array) of at most 80 lines that holds the line. Gaps are named as `… lines a-b`; the last one says how to ask for another place. No flag. The same holds for CSS, HTML and JSON places. A symbol of at most 80 lines is printed whole, as today.
- **`outline-exports`.**
  - Top-level symbols that the file exports are marked `export` (or `export default`): from the `export` keyword, from local `export { a, b as c }` lists and from `export default <name>`. The TS provider reads this from the source; the language servers do not say it.
  - Re-exports (`export * from`, `export { a } from`, `export * as ns from`, `export type { T } from`) are entries of their own, as written. They are not followed into the target file.
  - **BREAKING** (output): the servers' own entries for export lists (tsgo) and `export default E` (ts-ls) go away; both engines give the same text.
  - `outline` takes several files and folders. A folder means its TS/JS files at any depth, tests and ignored files left out, in path order. With several files the default depth is 1. One budget of 300 entry lines for the whole answer; files that do not fit are paged with `+K more files → --offset N`.
  - `--exports`: only the exported entries and re-exports of each file; files without exports are counted in one line.
- **`outline-tests`.** The test calls of a file are entries: `describe`, `it`, `test`, `suite`, their `.only`, `.skip`, `.todo`, `.concurrent` forms, `test.describe` and `test.step`, and the hooks `beforeAll`, `beforeEach`, `afterAll`, `afterEach`. Each shows its range and its title as written: `7-9  it("adds an item")`. Without `--depth` they are listed at any depth. The data comes from the language servers, which already name these callbacks (`it("adds an item") callback`) on both engines; the TS provider only keeps and renames them. No new dependency. `groot at x.test.ts:<line>` already answers with the enclosing test; it now names it the same way, and so does `groot grep`. `.each` tables are not in this change (see design).
- **`instructions-v2`.** A new instructions block: five swap lines in the agents' own words (`rg -n X -A20 a.ts` → `groot def X`, `sed -n 120,160p a.ts` → `groot at a.ts:140`, `rg "^export" src` → `groot outline src --exports`, listing tests → `groot outline a.test.ts`, `rg X src -g '!*.test.*'` → `groot grep X src`), every command (one line each), and three facts (output is already capped, no `| head`; several matches; several commands in one shell line with `;`). About the same size as today (about 600 tokens against 584), within the 620 budget. `--help` gets the new forms and the cap fact.
- Version 0.10.0 and release notes in `docs/project-context.md`; the D11 item text follows the owner's decision to keep `brief`, `hover` and `impl` in the block.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shell-command`: `at` window; `outline` with several files, folders, `--exports` and `--offset`; help text.
- `outline`: export marks, re-export entries, the exports view, test entries with ranges, the depth rule for test entries, the line budget for several files.
- `ts-provider`: how the TS provider finds exports and test calls.
- `agent-guide`: the intro, the swap lines and the fact lines of the block.
- `read-tools`: the body rule no longer covers `groot at` over the cap (it prints a window).

## Impact

- Code: `src/shell/at.ts`, `src/shell/shell.ts` (`atCommand`, the `outline` command), `src/shell/format.ts` (`formatAt`, `HELP`), `src/tools/outline.ts`, `src/tools/format/outline.ts`, `src/tools/format/shared.ts` (`symbolText`), `src/providers/types.ts` (one new optional hook), `src/providers/ts/outline.ts`, `src/providers/ts/index.ts`, `src/guide.ts`, `skills/groot/shell-instructions.md`, README, CLAUDE.md, `package.json`, `docs/project-context.md`.
- Tests: goldens for `at` windows, the TS outline of exports and of tests on both engines, several-file and folder outlines, the new block and help.
- No new dependency, no config. One new flag (`--exports`) and `--offset` for `outline`.
