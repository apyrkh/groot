## 1. Probe

- [x] 1.1 documentSymbol, hover and typeDefinition on a TSX fixture with tsgo and ts-ls; why groot drops a body (recorded in design.md)

## 2. Outline

- [x] 2.1 Provider hook `outlineLocal` and the generic body rule in `toNodes` (children in source order); fake-server test of the default rule passes
- [x] 2.2 TS provider: named inner functions, hook values, statement hook callbacks; destructuring label; unit tests in `test/tools/outline.test.ts` pass
- [x] 2.3 Formatter joins same-line siblings; format tests and goldens updated

## 3. Hover

- [x] 3.1 `lsp_hover` lists interface members by `typeDefinition` + `documentSymbol`, cap 30; format tests (cap, one member, multi-line member) pass

## 4. Fixtures, goldens, verify

- [x] 4.1 TSX fixture source; outline and hover goldens equal on tsgo and ts-ls
- [x] 4.2 Changed goldens reviewed and updated (the shapes outline gains its inner functions; no enclosing-name or Python golden changed)
- [x] 4.3 Outline size before/after on this repo's `src/` recorded in design.md
- [x] 4.4 `bun run verify` green; no language-server process left
