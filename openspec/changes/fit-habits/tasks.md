## 0. Start

- [x] 0.1 Rebase on `main` after `shell-only` and `trust-fixes` are merged. Check that `bodyLines` has the 80/60 rule and that the deltas here still match the specs as those changes left them (`Commands`, `Flags`, agent-guide, read-tools `lsp_definition output`). Verify: `openspec validate fit-habits --strict` passes. Checked 2026-12-10: `bodyLines` prints whole up to 80 lines, else 60 and a cut line; the four requirements on `main` equal the start of the deltas.

## 1. Fixtures (each test fails before its part is built)

- [ ] 1.1 `test/fixtures/habits/src/Page.tsx`: a component of about 240 lines with a 32-line `const columns = [...]`, a handler, a `.map` callback and long JSX (the shape in design A). Verify: `groot at src/Page.tsx:100` shows no line 100 today.
- [ ] 1.2 `test/fixtures/habits/src/exp.ts` with every export form of ts-provider "Exports in the outline" (keyword, list over lines, alias, `export default <name>`, default function), `src/index.ts` with re-exports (also over lines, `export type`, `export * as`), `src/main.ts` with no exports, `src/x.cjs` with `module.exports`, and `src/a.test.ts`. Verify: today tsgo lists `b`, `cc` on the list line and ts-ls lists `default`.
- [ ] 1.3 `test/fixtures/habits/src/cart.test.ts` with the test forms of ts-provider "Test calls in the outline" (nested `describe`, `it.skip`, `test.only`, `test.describe`, `test.step`, hooks, `function () {}` callback, computed and 160-character titles, `.each`, `it.todo`). Verify: today `outline` shows only the top-level `describe(…) callback`.

## 2. A. at-window

- [ ] 2.1 Pure window choice in `src/shell/at.ts`: given the symbol, all nodes and the asked lines, return the head lines and the merged windows (±20, grown to the largest inner node of at most 80 lines, that node alone when over 80). Verify: unit tests for a JSX line, a line in `columns`, two far lines, two near lines (merged), a line near the start (head inside the window), a line near the end (no last gap).
- [ ] 2.2 `formatAt`: when the body is over 80 lines, print the head, numbered window lines (cut at 200) and the gap lines with the `another place` hint on the last one; whole bodies unchanged. Verify: goldens `at-window-jsx`, `at-window-local`, `at-window-two`, and the existing `at-format` and `at-store` goldens unchanged except the cut case, which becomes a window.
- [ ] 2.3 `atCommand` passes the window data for TS and structure-only files. Verify: integration test on the Page fixture on tsgo and ts-ls (same text), and a golden for a 300-line `dependencies` object in a JSON fixture (`web-at-window`).

## 3. C. outline-tests

- [ ] 3.1 TS provider: keep test-call callbacks in bodies (`tsOutlineLocal`), label `test` and the shown name (strip ` callback`, cut the title at 100, computed title from the call line, hooks as `beforeEach()`). Verify: unit tests on names from both engines (`…,...` and `…...)` cuts give the same name).
- [ ] 3.2 Formatter: a `test` entry prints its name alone and `<start>-<end>` in place of the line; `symbolText` prints a `test` label as the name. Verify: formatter goldens.
- [ ] 3.3 Depth rule: without `--depth`, test entries are listed at any depth under a listed test entry; the tool knows whether `--depth` was given. Verify: goldens for the cart fixture without `--depth` and with `--depth 1`.
- [ ] 3.4 Verify: integration test, cart fixture outlined on tsgo and ts-ls gives equal text; `groot at src/cart.test.ts:8` gives `it("adds an item") (lines 7-9) in describe("cart") (lines 3-46)`; `groot grep` with `--tests` shows a hit under its `it(...)`.

## 4. B. outline-exports

- [ ] 4.1 Provider hook `outlineExports(lines)` in `src/providers/types.ts` and the TS rules in `src/providers/ts/outline.ts`; `tsOutlineLabel` returns `null` for server symbols on export statement lines. Verify: unit tests per form, including multi-line lists and re-exports, and the CommonJS case.
- [ ] 4.2 `OutlineNode` gets the export mark and alias; re-export entries (label `export`) join the nodes; the formatter prints the prefix, ` as <alias>`, and counts re-exports. Verify: goldens for `exp.ts` and `index.ts`, equal on tsgo and ts-ls (integration test).
- [ ] 4.3 `--exports` view (header `N exports`, depth 1, no nested line, `no exports`) and the usage error with `--depth`. Verify: goldens for one file, one file with none, and the error.
- [ ] 4.4 `outline` command: several paths, folder listing (provider files with a language server, tests and ignored files out, path order, error line for an empty folder), default depth 1 with several files, sections joined by an empty line. Verify: shell tests on the habits fixture: folder, shell expansion, bad path among good ones (exit 1), test file named explicitly.
- [ ] 4.5 Budget and paging: 300 entry lines over all sections, first file always shown, `+K more files → --offset N`, `--offset` for `outline`, files after the budget not asked. Verify: a shell test on a generated folder of 40 files (paging line, the next page with `--offset`), and a fake-server test that counts the `documentSymbol` requests.
- [ ] 4.6 `--exports` on several files: no section for a file without exports, `(N files with no exports)`. Verify: golden for the habits fixture folder.

## 5. D. instructions-v2

- [ ] 5.1 `src/guide.ts`: swap lines, command lines (folded `def`, `rename`, `mv`; new `at` and `outline` text), fact lines, new intro; `renderInstructions` in the order of agent-guide "Block shape". Verify: the shape test, the "every line runs" test (also the swap side), budget at most 620 (expected about 596).
- [ ] 5.2 Write `skills/groot/shell-instructions.md` (`node dist/groot.js instructions > …`), the README block and the CLAUDE.md dogfood block. Verify: the copy tests pass.
- [ ] 5.3 `HELP`: new usage of `at` and `outline` (`<file|folder> …`, `--exports`, `--offset`), and the footer line about capped output and `;`. Verify: help golden, at most 45 lines, the help-names-every-command test.

## 6. Finish

- [ ] 6.1 `package.json` version 0.10.0; "Release notes 0.10.0" above "Release notes 0.9.0" in `docs/project-context.md` (what, New, Changed output, How to move: paste the new block of `groot instructions`); the top status line and D11 item 4 marked built; D11 item 4 text says `brief`, `hover` and `impl` stay and the block is about the same size. Verify: `node dist/groot.js --version` prints `0.10.0`.
- [ ] 6.2 `FORCE_COLOR=1 bun run verify` is green.
- [ ] 6.3 Dogfood on this repo from `dist/groot.js`: `at` in a long function, `outline src/tools --exports`, `outline test/shell.test.ts`, `outline src/shell/*.ts`; stop the language servers started.
