## 1. Pure parts (no model, no process)

- [x] 1.1 `bench/ab/stream.ts`: parse a Claude Code stream-JSON transcript into a run record (start event: model, version, MCP servers, tools, plugins, skills, sandbox; tool calls by tool with `Bash` split by first command word, groot tools by name, `ToolSearch`, `Agent`, subagent calls marked; result event: turns, duration, cost, usage, stop subtype, permission denials, final text; one-call traces: `body: true`, Read after `lsp_definition`/`symbol_brief` on the same file, references pages); verify unit tests in `test/bench/ab-stream.test.ts` on small synthetic transcripts (no real session data)
- [x] 1.2 Same module: the arm check of the start event (MCP servers and tool names against the arm); verify unit tests for a stray MCP server, a missing groot server and a leftover user skill, each giving `invalid`
- [x] 1.3 `bench/ab/checks/answer.ts`: read the last `ANSWER:` block; set and number matchers that ignore case, order, `#` and `this.`; verify unit tests for each answer task's expected and wrong answers (extra name, `src/client/` path, `66`)
- [x] 1.4 `bench/ab/budget.ts`: the ledger (append, sum, resume) and the next run's cap (`min(perRunCap, cap - spent - margin)`, stop at 0 or below); verify unit tests for the spec's "Cap reached" scenario and for a restart that reads an existing ledger
- [x] 1.5 `bench/ab/report.ts`: per task and arm, pass k/n and median (min-max) of cost, turns, tool calls, tokens and wall time; one plain-baseline and one rich-baseline comparison, nothing pooled; skip `invalid` runs; a privacy scan of the output (home path, user name, temp folder names); verify unit tests for the median and spread, for the two-baseline split, and for the scan failing on a planted home path

## 2. Tasks, checks and references

- [x] 2.1 `bench/ab/rich-guidance.md`: the generic `rg`/`fd`/line-range text (about 10 lines, no groot); verify by reading it that it names no groot tool and holds no private text
- [x] 2.2 `bench/ab/tasks.ts`: the 8 tasks of design Decision 6 (repo, SHA, prompt, setup, check, reference); verify each prompt names no tool and ends with the `ANSWER:` line for answer tasks
- [x] 2.3 Script checks in `bench/ab/checks/` for `hono-rename`, `hono-fix`, `tse-rename` and `click-rename` (diff guards, `tsc`, `vitest`, the click AST check and `runner.invoke(` count, `pytest`), and reference patches or scripts in `bench/ab/ref/`; the `hono-fix` setup bug in `checkOptionalParameter`; fix the exact tse typecheck command here; verify with 2.5
- [x] 2.4 Click venv for checks: `uv venv --python 3.11 spikes/.cache/click-venv` + `uv pip install pytest`, documented in `spikes/README.md`; verify `PYTHONPATH=src <venv>/bin/python -m pytest -q tests` passes on an untouched copy of click
- [x] 2.5 `--self-test` in `bench/ab/run.ts`: for every task, setup on a fresh copy, check fails (answer tasks: on an empty reply), reference applied, check passes; print each check's time; verify it exits 0 for all 8 tasks and exits 1 when one reference is broken on purpose

## 3. Runner

- [x] 3.1 Workspace: APFS copy (`cp -c -R`) of the pinned clone into a new temp folder, check that no parent folder holds `CLAUDE.md` or `AGENTS.md`, verify the SHA and a clean tree, apply and commit the setup, and after the run save `git diff`, stop leftover processes started from the copy, delete the copy; verify by a dry-run copy of tse with `node_modules` that the copy takes seconds and the folder is gone afterwards
- [x] 3.2 Arm builder: the command, settings JSON, MCP JSON and env of design Decision 3, the `rg`/`fd` shim folder for plain arms, `--append-system-prompt` for rich arms; verify a unit test of the built argument lists for all four arms
- [x] 3.3 `--probe`: the zero-cost isolation probe (local fake API that records request bodies without headers, dummy key, `HTTPS_PROXY` to a closed port) for all four arms; asserts no user instruction file, no skills list, only the arm's tools, rich text only in rich arms, groot instructions only in groot arms; verify it passes, and that it fails when `--setting-sources` is dropped (control); stop the fake API and every child process afterwards
- [x] 3.4 Campaign loop: seeded shuffle per repeat, one run at a time, 15-minute timeout, per-run cap from the ledger, start-event check (stop as `invalid` on mismatch), check after the run, record to `bench/ab/runs/<campaign>/` (git-ignored; add the folder to `.gitignore`), `--confirm-spend` required for `full`, refuse to mix Claude Code versions in one campaign, resume from the ledger; verify `--dry-run --campaign full` lists 160 runs with commands and the estimate and starts no `claude` process (checked with `pgrep`)

## 4. Pilot

- [x] 4.1 Run `--probe`, then `--dry-run --campaign pilot`; verify both pass and the dry run lists 8 runs (`hono-callers`, `hono-rename` × 4 arms × 1, `sonnet`, effort `medium`, cap $5)
- [x] 4.2 Run the pilot (on power, not battery); verify the ledger total is under $5, every run has a valid start event, and no groot, language server or `claude` process is left (`pgrep`); if the sandbox blocks a needed tool, stop and add `BLOCKED:` at the top of this file (design Decision 4). Note: the pilot ran on battery, not on power; the results' caveats say so
- [x] 4.3 Read the 8 transcripts by hand once: was each fail a real fail, did groot arms see groot's guide, did plain arms hit the `rg` shim; fix a check or the harness if a result is wrong, and note what was fixed
- [x] 4.4 Projection for the full run from the pilot medians (per task kind), printed by the dry run; verify it is written in the docs section and in design.md's open question

## 5. Results and docs

- [x] 5.1 Write `bench/results/ab-pilot.json` and run the privacy scan; verify no home path, user name or temp folder name is in it
- [x] 5.2 `docs/BENCHMARKS.md`: section "Agent A/B test" (question, arms, isolation and how it was checked, tasks and checks, metrics, budget, the pilot's two baseline tables, caveats: 1 repeat says nothing about groot yet; the full run waits for the user); verify the numbers match the JSON
- [x] 5.3 `docs/project-context.md` D3 item 7: one "Built (date)" status line (harness, 8 tasks, pilot; full run waits for the user's OK on spend); §1 and D4 unchanged; verify with `git diff docs/project-context.md`
- [x] 5.4 `bun run verify` passes (build, typecheck, lint, tests including `test/bench`)
