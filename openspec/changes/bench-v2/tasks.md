## 1. Flows, requests and turns

- [ ] 1.1 `bench/tokens.ts`: add `tool` and `turn` to `Step`, and `flows: { groot, baseline }` with `tokens`, `requests` and `turns` per flow to each result; keep the old `groot`/`baseline` arrays and token fields as they are; verify `bun run typecheck` passes
- [ ] 1.2 Set `tool` and `turn` on every step of tasks 1-26 by the rule in design.md (decision 1): pages of references in turn 2, rename baseline in 3 turns, task 7 baseline in 3 turns, `symbol_brief` baselines in 1 turn; verify by reading the printed table that task 8 shows groot 3 requests / 2 turns and task 5 baseline 9 requests / 3 turns
- [ ] 1.3 Print `req` and `turns` per side in the per-task table, and add the `requests` and `v2` summary keys (design decision 6); verify the four C7 summary keys are computed over tasks 1-26 only

## 2. groot flow follows the answer

- [ ] 2.1 In the references and rename helpers, after the last page, parse `not searched:` lines and the way-on line; repeat the call up to the named number (each in a new turn), or add one `rg -w` step over the named files; verify with a unit test on a recorded note (2.2) and on the test-layout tasks (4.1)
- [ ] 2.2 Keep the note parser in `bench/completeness.ts`; unit test in `test/bench/completeness.test.ts` for "repeat N calls", "search as text" and "+N more not searched"; verify `bun test test/bench` passes

## 3. Completeness check

- [ ] 3.1 `bench/completeness.ts` (pure, no process or file access): parse the file set of a references answer (snippet form and compact form, all pages) and of a rename answer; fail when the parsed counts differ from the header; verify unit tests on recorded outputs of tasks 3, 5, 8 and 21 from `bench/results/tokens.json`
- [ ] 3.2 Same module: classify oracle files into found / named / explained / known miss / unexplained, list groot-only files, find stale notes, and compute baseline misses and false hits; verify unit tests for a comment hit, a same-name symbol, a stale `known-miss`, a stale `not-a-ref` and a groot-only file
- [ ] 3.3 `bench/tokens.ts`: run the oracle (`rg -l -w`, whole workspace, task globs) for tasks 3, 5, 8, 9, 20, 21, 26 and the new tasks; not counted in any flow; print unexplained files with up to 3 `rg` lines, known misses, and per-file line counts; exit 1 on unexplained or stale; write `completeness` per task and in the summary; verify a run with an empty notes file fails and lists the files
- [ ] 3.4 Create `bench/completeness-notes.json`: review every `rg`-only file of every task, and write `not-a-ref` with a reason that names the hit (comment, string, other symbol) or `known-miss` with its cause; verify the full run exits 0 and each entry was looked at (no bulk entries without a reason)

## 4. New tasks

- [ ] 4.1 Tasks 27-28: generate the test-layout copy of the monorepo fixture (unlinked `tsconfig.test.json`, `__tests__` with no test config, root `e2e/` project, `scripts/check.mjs`, each using `computeTotal`); task 27 references, task 28 rename `dryRun`; verify every layout file is `found`, `named` or a recorded `known-miss`
- [ ] 4.2 Tasks 29-30 on `spikes/.cache/tse` at the pinned SHA (skip with one stderr line when the clone is missing): references of `getParserServices` and `isTypeAnyType`, with a `rg` baseline; verify both run, their flows follow any `not searched` note, and completeness passes
- [ ] 4.3 Keep tasks 27-30 out of the C7 summary keys; verify the four C7 values equal the committed ones

## 5. Results and docs

- [ ] 5.1 Run `bun run build && bun bench/tokens.ts` with the hono, click and tse clones; compare tasks 1-26 tokens and the four C7 summary values with the committed `bench/results/tokens.json` (must be equal; report any difference); commit the new JSON
- [ ] 5.2 `docs/BENCHMARKS.md`: add `req` and `turns` columns per side to the table, tasks 27-30, the turn rule, and a "Completeness" section (oracle, classes, notes file, known misses, limits: file level, aliases, baselines search `src` only); keep tokens first and the README unchanged; verify the numbers match the JSON
- [ ] 5.3 If the run found known misses, add a `fix-<name>` item to `docs/project-context.md` D3 right after `bench-v2` and before `server-handle-split` (the user decided this on 2026-11-30), with what, where, the likely cause and a "Done when" that removes the `known-miss` entries; verify the text names each known miss
- [ ] 5.4 `bun run check` passes (typecheck, lint, tests including `test/bench`)
