## 1. Harness support

- [x] 1.1 `bench/ab/workspace.ts`: add `mockito` to `Repo` and `SHAS` (`32938e6e79f1a650fff2ffe099a10b2c5cd7aee8`); verify `checkClone("mockito")` passes on the clean clone
- [x] 1.2 `bench/ab/arms.ts` / `run.ts`: groot arms get `GROOT_JAVA_HOME` (and `GROOT_JDTLS_PATH` if set) from the harness env; `run.ts` stops before a Java groot run when jdtls is not found; verify with `--dry-run` that the printed MCP config holds them
- [x] 1.3 `bench/ab/checks/answer.ts`: add `checkPaths` (exact set of repo-relative paths, `./` and backticks ignored); unit test with a pass, a missing path and an extra path

## 2. Candidate tasks

- [x] 2.1 Ground truth with no model: for `hono-get-callers`, `click-invoke-callers`, `mockito-mock-answer` and `hono-static-callers`, run groot's `lsp_references` on the symbol (a short script over `bench/client.ts`, like `bench/tokens.ts`) and read every hit by hand; write `bench/ab/ref/<id>.answer.txt`; note any difference to design Decision 1 in `design.md`; stop all language servers after
- [x] 2.2 Add the five candidates to `bench/ab/tasks.ts` with the design's prompts and checks (`checkNames` for the names tasks, `checkPaths` for `hono-static-callers`)
- [x] 2.3 `bench/ab/checks/scripts.ts`: `checkTseTypeNameRename` (no `getTypeName` word left in `type-utils` and `eslint-plugin`, `type-utils` exports `getTypeNameOf`, counts kept per file, no syntax errors, `packages/website` unchanged); reference `bench/ab/ref/tse-typename-rename.patch`
- [x] 2.4 `bun bench/ab/run.ts --self-test` passes: every new check fails on the start state and passes on its reference; one extra self-test case: the reference patch plus a renamed website `getTypeName` fails
- [x] 2.5 Preset `noisy-pilot` (the five candidates, cap $6, per-run cap $1.5); `bun bench/ab/run.ts --dry-run --campaign noisy-pilot --arms plain --repeats 5` lists 25 runs and the estimate, and starts no agent
- [x] 2.6 `bun run verify` passes; commit

## 3. Pilot (spends money; the main session ran it)

- [x] 3.1 Ran `--campaign noisy-pilot --arms plain --repeats 5` (25 runs): all valid, $1.62 of the $6 cap. The 5 groot sanity runs are dropped: `ab-rerun` (item 6) covers them
- [x] 3.2 Read every fail by hand: all 5 `mockito-mock-answer` fails were a wrong check (the agents found `ThreadLocalTest`, missing from the expected set); fixed in `ref/mockito-mock-answer.answer.txt`. Plain is 25/25 in fact (the results file keeps 0/5 as scored)
- [x] 3.3 Pilot rule dropped by the user (2026-12-02): correctness is at the ceiling (plain 25/25, 37/40 in the full run), so there is no "plain passes at most 3 of 5" filter. All 5 candidates are kept

## 4. Wrap-up

- [ ] 4.1 `noisy` preset with the 5 tasks in `run.ts` (`noisy-pilot` stays, so the results file rebuilds); `--self-test --campaign noisy` passes
- [ ] 4.2 `docs/BENCHMARKS.md` "Agent A/B test": a "Noisy tasks pilot" section with per-task plain pass, $ and turns, and the decision; `bench/results/ab-noisy-pilot.json` passes the privacy scan
- [ ] 4.3 `docs/project-context.md` D5: item 5 built, item 6 reshaped; `bun run verify` passes
