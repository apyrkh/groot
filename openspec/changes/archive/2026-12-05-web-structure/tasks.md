## 1. Parser and grammars

- [x] 1.1 Add `web-tree-sitter` 0.27.2 to `dependencies`; copy the three grammar `.wasm` files into `grammars/` with a `NOTICE`; add `grammars` to `files`; verify `bun install` and that the files load in a test
- [x] 1.2 `src/providers/web/tree-sitter.ts`: lazy loader (dynamic import, one parser per grammar, grammar found by walking up from the module file); verify through the web shell tests on Bun and the packed tarball on Node 22/24

## 2. Seam

- [x] 2.1 `StructureProvider` and `StructureNode` in `src/providers/types.ts`; `ToolCoreDeps.structures`; `ToolContext.structure(file)` with the 2 MB and minified guards; verify with the guard tests in `test/shell/web.test.ts`
- [x] 2.2 Registry: `not available for .<ext> files: …` for a structure-only file, supported list unchanged; verify in `test/shell/web.test.ts` (`check` and `def` on a CSS file, the `no provider` list)
- [x] 2.3 `outline` tool answers from `ctx.structure` first; empty label printed as the name alone in outline, `at` and grep headers; `enclosingSymbol` counts empty-label nodes; verify with the `at` and grep goldens in `test/shell/web.test.ts`

## 3. Walkers

- [x] 3.1 CSS walker (rules, at-rules, custom properties, ERROR walked through); verify with goldens on a Tailwind 4 fixture and a broken file
- [x] 3.2 HTML walker (landmarks and ids, `tag#id.c1.c2.c3…`); verify with a golden
- [x] 3.3 JSON walker (nested keys, `[i]` items, flat key-path places); verify with goldens on a `tsconfig.json` with comments and a lock file within the cap and time

## 4. Wiring

- [x] 4.1 `bootCore` builds the structure providers; `shellDeps` passes them to grep; grep outlines structure files of the page outside the TS bound; separator and failed note reworded; verify with grep tests (TSX and CSS sides of a class) and updated goldens
- [x] 4.2 `groot status` lists the structure-only languages; verify with the status test in `test/shell/web.test.ts`
- [x] 4.3 `.html` mentions still counted by `refs` with the structure providers wired; verify with a test
- [x] 4.4 Instructions intro, regenerated `skills/groot/*.md`, CLAUDE.md block, README; verify with the sync and budget tests

## 5. Checks and docs

- [x] 5.1 Measure `groot outline <ts file>` before/after on node and bun; verify the parser is not imported on a TS call (lazy-load test)
- [x] 5.2 `npm pack`, install the tarball in a temp dir, run `groot outline` on a CSS, HTML and JSON file with node; record the size added
- [x] 5.3 Update D10 item 4 and Part B step 4 in `docs/project-context.md`; `bun run verify` green; `openspec validate web-structure --strict`

## 6. Review (dev-ship)

- [x] 6.1 Parser reset only on a failed import or init; `packageFile` stops at the package root; `not a file` shows the path as typed
- [x] 6.2 grep hits go to the entry around the match column; JSON items of nested arrays by all indexes
- [x] 6.3 Tailwind at-rule preludes masked and named from source; custom properties fold above 10 per block; goldens
- [x] 6.4 One long-line rule (50000 characters) for structure files too; refusal text in a pure formatter with goldens; neutral `-- other files --` separator
- [x] 6.5 e2e and the packed smoke run a structure command (Node 22/24, npx, bunx)
