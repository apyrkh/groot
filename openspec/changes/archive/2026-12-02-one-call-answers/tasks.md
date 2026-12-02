## 1. Shared symbol helpers

- [x] 1.1 `OutlineNode` keeps `endLine` (range end); `toNodes` fills it; `formatOutline` ignores it. Verify: every outline golden is unchanged.
- [x] 1.2 New `src/tools/enclosing.ts`: symbols of a file through `handle.sync` + `documentSymbol` (soft: a failure or timeout gives none; a cancel still throws); the enclosing node of a place (deepest node whose range holds it, plain identifier names only); the qualified name when the plain name repeats in the file; the body symbol at a target (deepest raw symbol whose `selectionRange` holds it). No language names. Verify: unit tests on fixed `documentSymbol` JSON (nested class/method, a const arrow with an inner function of the same name, a callback named `describe('x') callback`, a SymbolInformation flat answer); the architecture test passes.

## 2. `body` on `lsp_definition` and `symbol_brief`

- [x] 2.1 Formatter: the arrow line with `(lines a-b)`, plain body lines indented two spaces and cut at 200 characters, the 60-line cap with `+K more lines → Read lines a-b` (` or outline` when the symbol has members), the two `(no body: …)` notes. Verify: new goldens `fmt-definition-body`, `-body-cap`, `-body-cap-class`, `-body-none`, `-body-library`, `-body-many` (body on the largest target, others one line); existing definition goldens unchanged.
- [x] 2.2 `lsp_definition`: the `body` argument (description "Source of the definition, instead of Read"), the largest-symbol rule over the shown targets, the target file synced without a second readiness wait; every `kind`. Verify: TS fixture tests for a function, an arrow function in a const, a class, a method and an imported function from another package; a fake-server test that the readiness wait is not repeated.
- [x] 2.3 `symbol_brief`: the same argument and rule over the definition targets; body after the doc line, in place of the signature. Verify: goldens `fmt-brief-body`, `fmt-brief-body-cap`; the TS fixture test.
- [x] 2.4 Python and overloads. Verify: Python fixture tests for a decorated function (range includes the decorator) and an `@overload` function (body of the implementation); a TS fixture with overloads on ts-ls and on tsgo (body of the implementation, or the rule adjusted and recorded in design.md if an engine lists symbols otherwise).

## 3. Enclosing names and the default page

- [x] 3.1 `DEFAULT_LIMIT` 100 for `lsp_references` (max stays 200). Verify: existing refs goldens updated only where the page changes; a fixture test where 69-ref-like data fits one page.
- [x] 3.2 Formatter: compact runs joined with ` · `, `in <name>: ` in the snippets form, names left out when unknown. Verify: goldens `fmt-refs-names` (module-level run first, named runs, a qualified name, a module-level run after a named one), `fmt-refs-names-snippets`; the paging and hint lines unchanged.
- [x] 3.3 `lsp_references`: names for the refs of the page only; no symbols request for a file whose page refs are all on import lines; names never fail the call. Verify: a fake-server test counts `documentSymbol` requests (none for an import-only file, one per other file, none for files of other pages); a fake-server test where `documentSymbol` errors gives the answer without names.
- [x] 3.4 `symbol_brief` `uses:` items get names. Verify: golden `fmt-brief-uses-names`; the existing `fmt-brief-uses` stays valid for uses with no name.
- [x] 3.5 Real engines. Verify: TS (ts-ls and tsgo) and Python fixture tests show names for a function, a method (qualified when repeated) and a module-level import; `GROOT_TEST_JAVA=1` Java goldens (`java-references`, `java-brief`) updated in the CI Java job or on power, not on battery. Done: `java-references` updated by reasoning (jdtls names `total(List<Shape>)` cut to `total`), to be confirmed by the CI Java job; `java-brief` unchanged (callers come from call hierarchy).
- [x] 3.6 Latency. Verify: `bun bench/latency.ts` on hono and click with the new default page: warm p50 under 300 ms for `lsp_references` and `symbol_brief`; numbers in `docs/BENCHMARKS.md`. Stop every server afterwards.

## 4. Name in a file without `line`

Split out to a later change `name-addressing` (design Decision 4); no tasks here.

## 5. Guide and schema

- [x] 5.1 Guide lines from design.md ("Decisions without the user"); regenerate `skills/groot/SKILL.md`. Verify: guide budget test (at most 250 tokens), topics test updated per the agent-guide delta, SKILL.md sync test.
- [x] 5.2 Schema: `lsp_references` description "All uses of a symbol, by file and enclosing function, paged.". Verify: the schema budget test passes; `tools/list` measured at about 1169 tokens (1114 before; measured: 1161 by the bench, 1116 before), written in `docs/BENCHMARKS.md`.

## 6. Benchmark

- [x] 6.1 `bench/completeness.ts`: the compact parser reads runs (names and ` · `) and the `in <name>: ` snippet prefix; the references flow pages by the header range. Verify: unit tests in `test/bench` for both forms; a page count mismatch still fails.
- [x] 6.2 Tasks 33-35, 37, 38 (benchmark delta) with `groot`, `groot-before` (33-35) and `baseline` flows, summed in a new summary key. Verify: `bun bench/tokens.ts` with `GROOT_JDTLS_PATH` unset or invalid (Java skipped) exits 0; task 33 shows 1 request and 1 turn for groot, 2 and 2 for the other flows.
- [x] 6.3 Re-run on the pinned clones. Verify: completeness has 0 unexplained and 0 stale; every token change of tasks 1-30 is listed in `docs/BENCHMARKS.md` with its cause (page size, names), as `fix-missed-refs` did; the C7 summary keys are recomputed and explained.

## 7. Docs and wrap-up

- [x] 7.1 README: `body`, enclosing names, page 100. Verify: diff reviewed; no local paths.
- [x] 7.2 `docs/project-context.md`: D3 item 6 "Built" line with what was kept, cut and split out (`name-addressing`) and the key numbers; §1 unchanged. Verify: diff reviewed.
- [x] 7.3 `bun run verify` passes; `openspec validate one-call-answers --strict` passes; `pgrep -fl 'tsgo|basedpyright|typescript-language-server|java'` shows no process started by the work.
