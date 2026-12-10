## 0. Start

- [x] 0.1 Rebase on `main` after `shell-only` and `trust-fixes` are merged. Check that `bodyLines` has the 80/60 rule and that the deltas here still match the specs as those changes left them (`Commands`, `Flags`, agent-guide, read-tools `lsp_definition output`). Verify: `openspec validate fit-habits --strict` passes. Checked 2026-12-10: `bodyLines` prints whole up to 80 lines, else 60 and a cut line; the four requirements on `main` equal the start of the deltas.

## 1. Fixtures (each test fails before its part is built)

- [x] 1.1 `test/fixtures/habits/src/Page.tsx`: a component of about 240 lines with a 32-line `const columns = [...]`, a handler, a `.map` callback and long JSX (the shape in design A). Verify: `groot at src/Page.tsx:100` shows no line 100 today.
- [x] 1.2 `test/fixtures/habits/src/exp.ts` with every export form of ts-provider "Exports in the outline" (keyword, list over lines, alias, `export default <name>`, default function), `src/index.ts` with re-exports (also over lines, `export type`, `export * as`), `src/main.ts` with no exports, `src/x.cjs` with `module.exports`. Verify: today tsgo lists `b`, `cc` on the list line and ts-ls lists `default`.
- [x] 1.3 `test/fixtures/habits/src/cart.test.ts` with the test forms of ts-provider "Test calls in the outline" (nested `describe`, `it.skip`, `test.only`, `test.describe`, `test.step`, hooks, `function () {}` callback, computed and 160-character titles, `.each`, `it.todo`). Verify: today `outline` shows only the top-level `describe(…) callback`.

## 2. A. at-window

- [x] 2.1 Pure window choice in `src/shell/at.ts`: given the symbol, all nodes and the asked lines, return the head lines and the merged windows (±20, grown to the largest inner node of at most 80 lines, that node alone when over 80). Verify: unit tests for a JSX line, a line in `columns`, two far lines, two near lines (merged), a line near the start (head inside the window), a line near the end (no last gap).
- [x] 2.2 `formatAt`: when the body is over 80 lines, print the head, numbered window lines (cut at 200) and the gap lines with the `another place` hint on the last one; whole bodies unchanged. Verify: golden `at-window-jsx` (a JSX line, a line in `columns`, two far lines), unit tests of the window text, and the existing `at-format` and `at-store` goldens unchanged except the cut case, which becomes a window.
- [x] 2.3 `atCommand` passes the window data for TS and structure-only files. Verify: integration test on the Page fixture on tsgo and ts-ls (same text), and a golden for a 300-line array in a JSON file (`web-at-window`; see design, decisions).

## 3. C. outline-tests

- [x] 3.1 TS provider: keep test-call callbacks in bodies (`tsOutlineLocal`), label `test` and the shown name (strip ` callback`, cut the title at 100, computed title from the call line, hooks as `beforeEach()`). Verify: unit tests on names from both engines (`…,...` and `…...)` cuts give the same name).
- [x] 3.2 Formatter: a `test` entry prints its name alone and `<start>-<end>` in place of the line; `symbolText` prints a `test` label as the name. Verify: formatter goldens.
- [x] 3.3 Depth rule: without `--depth`, test entries are listed at any depth under a listed test entry; the tool knows whether `--depth` was given. Verify: goldens for the cart fixture without `--depth` and with `--depth 1`.
- [x] 3.4 Verify: integration test, cart fixture outlined on tsgo and ts-ls gives equal text; `groot at src/cart.test.ts:8` gives `it("adds an item") (lines 7-9) in describe("cart") (lines 3-46)`; `groot grep` with `--tests` shows a hit under its `it(...)`.

## 4. B. outline-exports

- [x] 4.1 Provider hook `outlineExports(lines)` in `src/providers/types.ts` and the TS rules in `src/providers/ts/outline.ts`; `tsOutlineLabel` returns `null` for server symbols on export statement lines. Verify: unit tests per form, including multi-line lists and re-exports, and the CommonJS case.
- [x] 4.2 `OutlineNode` gets the export mark and alias; re-export entries (label `export`) join the nodes; the formatter prints the prefix, ` as <alias>`, and counts re-exports. Verify: goldens for `exp.ts` and `index.ts`, equal on tsgo and ts-ls (integration test).
- [x] 4.3 `--exports` view (header `N exports`, depth 1, no nested line, `no exports`) and the usage error with `--depth`. Verify: goldens for one file, one file with none, and the error.
- [x] 4.4 `outline` command: several file paths, a folder is an error line with the hint, default depth 1 with several files, sections joined by an empty line. Verify: shell tests on the habits fixture: shell expansion, a folder (error, others answered, exit 1), bad path among good ones (exit 1).
- [x] 4.5 Budget: 300 entry lines over all sections, first file always shown, the last line names the files not shown, files after the budget not asked. Verify: a shell test on a generated set of 40 files that counts the outline calls (26: 25 shown and the one that did not fit).
- [x] 4.6 `--exports` on several files: no section for a file without exports, `(N files with no exports)`. Verify: golden for the habits fixture files.

## 5. D. instructions-v2 and E. line ranges

- [x] 5.1 `src/guide.ts`: swap lines that remove a guess (no `sed -n` → `at`), the idea line, command lines (folded `def`, `rename`, `mv`; new `at` and `outline` text), fact lines, new intro; `renderInstructions` in the order of agent-guide "Block shape". Verify: the shape test, the "every line runs" test (also the swap side), budget at most 620.
- [x] 5.2 Write `skills/groot/shell-instructions.md` (`node dist/groot.js instructions > …`), the README block and the CLAUDE.md dogfood block. Verify: the copy tests pass.
- [x] 5.3 `HELP`: new usage of `at` and `outline` (`<file> …`, `--exports`), and the footer line about capped output and `;`. Verify: help golden, at most 45 lines, the help-names-every-command test.
- [x] 5.4 Line-range audit: run every reading command on this repo; list here what gives no `file:line` or range; fix each in the smallest way, with a golden that fails before.
  - Findings (run on this repo, 2026-12-10):
    - `def`, `def --no-body`, `impl`, `symbols`, the several-matches list, the "also members" note: `file:line` (and `(lines a-b)` with a body). Fine.
    - `def` body cut: `+K more lines → read lines a-b`, the file in the header line. Fine.
    - `brief`: `file:line:col` in the header, callers as `file:line name`. Fine.
    - `refs`, `check`: a file line, then `line:col` per use or error under it. Fine.
    - `at`: header `(lines a-b)` and the parent `(lines c-d)`; windows number each line and name each gap. Fine.
    - `outline`: the file in the header, a line per entry, a range per test entry. Fine.
    - `hover` by name: no place at all. Fixed: one line `<name> → <file>:<line>` first (golden in `read-helpers.test.ts`).
    - `grep`: the symbol had its range, the symbol around it had none (`in method add`). Fixed: `in method add (lines 9-13)`, as `at` says it (goldens `grep-one-hit`, `grep-one-symbol`, `grep-workspace`, `web-grep-class`).

## 6. Bench

- [x] 6.1 `bench/usage-scan*.ts`: the three counts of design F, with unit tests on made-up transcripts.
- [x] 6.2 `bench/results/tokens.json`: the 6 `groot groot` calls corrected; `bench/ab/stream.ts` counts each groot call of a chain (`&&`, `;`), with a test; `spikes/s13-compare.ts` deleted (noted in `spikes/README.md`). The corrected `tokens.json` has 6 calls fixed (5 groot flows and 1 `before` flow), each 1 token less, and the sums and ratios recomputed from the stored steps.

## 7. Finish

- [x] 7.1 `package.json` version 0.10.0; "Release notes 0.10.0" above "Release notes 0.9.0" in `docs/project-context.md` (first release of `@apyrkh/groot`, holds 0.9.0 with a pointer to its notes, plus `trust-fixes` and `fit-habits`; New, Changed output, How to move: paste the new block of `groot instructions`); 0.9.0 marked built, not published; the top status line and D11 items 3 and 4 marked built; D11 item 4 text says `brief`, `hover` and `impl` stay, and the guiding idea. Verify: `node dist/groot.js --version` prints `0.10.0`.
- [x] 7.2 `FORCE_COLOR=1 bun run verify` is green.
- [x] 7.3 Dogfood on this repo from `dist/groot.js`: `at` in a long function, `outline src/tools/*.ts --exports`, `outline test/shell.test.ts`, `outline src/shell/*.ts`; stop the language servers started.
