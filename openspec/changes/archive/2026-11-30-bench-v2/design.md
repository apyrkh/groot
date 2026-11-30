## Context

See proposal.md (Why). Current state:

- `bench/tokens.ts` runs 26 scripted tasks. Each task has a `groot` and a `baseline` list of steps (call text and output text). It counts tokens with `gpt-tokenizer` and writes `bench/results/tokens.json`. It exits with an error only when the tool schema is over 1,800 tokens.
- The steps already are the calls: task 8 has 3 groot steps (pages) and task 5 has 9 baseline steps (`rg`, 4 Reads, 4 Edits). Nothing counts them, and nothing says which ones could go out together.
- Baselines use `rg` over `src` only. groot answers are never compared with anything.
- Repos: the fixtures (single, monorepo, python, sep-tests), hono (TS, 293 files in `src`, pinned), click (Python, pinned). typescript-eslint (`tse`, about 19 packages, pinned) is cloned for S1 and S4 but not used by the bench.
- `test-project-coverage` (v0.2.1) measured on hono that "files that mention the name but have no result" gives 2 to 41 false alarms per reference task (comments, other symbols with the same name). So a raw `rg -w` diff cannot be a pass/fail gate.
- A quick look while writing this: on click, `rg -lw Context` finds 25 files (11 in `src/click`, 14 in `tests/`); the task 21 answer lists 8 files, all in `src/click`. The first bench-v2 run will likely flag the `tests/` files. That is the class of miss this item must catch.

## Goals / Non-Goals

**Goals:**
- Requests and turns per task and per flow, as numbers `one-call-answers` can move and `ab-test` can reuse.
- A completeness gate that has no false alarms after one review, and that fails on any new silent miss.
- Coverage of the "unknown test layout" class, on a fixture and on real repos.

**Non-Goals:**
- No change to `src/`, tool output, schemas or the package. A miss found by the bench is reported, not fixed here.
- No live agent runs and no "rich" or "plain" baselines; that is `ab-test`.
- No new flows for one-call options; `one-call-answers` adds them.
- No change to the C7 numbers, the README, or the KPI headline (tokens stay first; D4).
- No CI job for the bench (it needs the clones). Only the pure parts get unit tests in `bun run check`.

## Decisions

### 1. A flow is a list of steps with a tool and a turn

Each step gets `tool` and `turn` fields; a task gets `flows: { groot, baseline, ...more }`. `requests` = steps in the flow; `turns` = the highest turn. The script sets each turn by hand, next to the step, with one rule: a new turn only when the step needs an earlier output.

- Paged references: page 1 in turn 1, the other pages in turn 2 (the header gives the total).
- Rename baseline: `rg` (1), Reads (2), Edits (3).
- Task 7 baseline: `rg` in the file (1), `rg` in the imported file (2), Read (3).
- `symbol_brief` baseline: three groot calls in turn 1.

Why: tokens alone hide round trips, and requests alone hide that parallel calls cost one wait. `one-call-answers` is about both. Alternatives: count requests only (simpler, but `symbol_brief` would look like it saves 2 waits when it saves 0); infer turns from data flow automatically (more code, harder to review than one number per step).

Old fields (`groot`, `baseline` step arrays) stay in the JSON as they are, so old readers and diffs keep working; `flows` points to the same steps.

### 2. groot flow follows the answer

The flow pages to the end, and follows `not searched:` notes (repeat the call, or one `rg -w` over the named files). Why: a request count that stops before the full answer would make groot look cheaper than it is. On the pinned clones no C7 task shows a note today (`tokens.json` did not change with `test-project-coverage`), so the C7 numbers stay the same.

### 3. Completeness: `rg -w` oracle, file level, a reviewed notes file as the gate

How it works:
- Oracle: `rg -l -w <name>` over the whole workspace, with the task's globs (TS: the provider's extensions; Python: `*.py`). `rg` already skips ignored files (`node_modules`, `dist`). Not counted in any flow.
- groot file set: parsed from the final answer of the flow (all pages, all repeat calls). The parser checks its result against the header (`N refs in M files`, `N edits in M files`) and fails the run when they differ, so a format change cannot pass silently.
- Classes per oracle file: found, named, explained, known miss, unexplained (see the spec). Only unexplained and stale notes fail the run.
- `bench/completeness-notes.json`: `{ "<task id>": { "<file>": { "kind": "not-a-ref" | "known-miss", "why": "..." } } }`. The run prints every unexplained file with up to 3 `rg` lines, so the reviewer can sort it fast.

Why this option over the others:
- **Raw `rg -w` diff as a gate:** fails every run on hono (2-41 false alarms per task). Rejected.
- **`rg` hits filtered to code (strip comments and strings):** needs a comment and string parser per language in the bench, and still flags other symbols with the same name (task 9, `mergePath`). Rejected as the gate.
- **Hand-written expected-file lists per task:** exact, but must be written from scratch for every task and goes stale silently when a test file is added. Rejected.
- **A list for a human to check, no gate:** no regression protection. Rejected.
- **Compiler-API ground truth (`spikes/lib/groundtruth.ts`):** TS only, and S4 showed it misses destructured re-exports (134 refs on tse). Not language-agnostic. Rejected.
- **Chosen:** `rg` gives the superset for any language; the notes file is reviewed once and only grows when the repo or groot changes. The pinned SHAs make the result stable. False alarms are paid once, in review, not on every run.

File level, not line level: the miss class we care about (a whole test file or project not loaded) shows up per file, and line-level notes would need hundreds of entries (task 21 has 141 refs). Partial misses inside a found file are not caught; per-file line counts (`rg` hits vs groot refs) are printed as information only.

### 4. Baseline checked too

The baseline flow's file set is compared with the same oracle: its misses (it searches `src` only) and its false hits (explained files it returns, like the second `mergePath`) are reported, not gated. Why: `ab-test` needs both sides' completeness, and it shows what the token ratio does not (task 9 baseline is wrong).

### 5. New tasks

- **27-28, test layouts.** A copy of the monorepo fixture, made at run time like task 11. It adds files that use `computeTotal` in four layouts: `packages/app-a/test/` with a `tsconfig.test.json` that nothing links; `packages/app-b/src/__tests__/` left out of its `tsconfig.json`, with no test config (a vitest-style layout); a root `e2e/` folder with its own `tsconfig.json` that nothing references; and a root `scripts/check.mjs`. Task 27: references; task 28: rename `dryRun`. Why generated: it keeps the test fixtures unchanged, and the layouts are bench-only. Why these four: `sep-tests` already covers the one known layout; these are the ones the provider does not know by name.
- **29-30, typescript-eslint.** References of `getParserServices` (about 75 files by `rg`, used through a destructured barrel re-export) and `isTypeAnyType` (49 refs, 2 packages), at the pinned S1 SHA. Skipped when the clone is missing. Why: the bench has no large monorepo, and §1 "Target" says groot pays off there. These tasks are the most likely to show `not searched` notes and repeat calls, which is what the request count must handle.
- Completeness runs on tasks 3, 5, 8, 9, 20, 21, 26, 27, 28, 29, 30. Tasks 1-2, 4, 6-7, 10-19, 22-25 are not location sets.

### 6. Summary keys

The four C7 keys stay, over tasks 1-26. New keys: `v2` (tokens, requests and turns per side over all tasks run), `requests` (per side, for tasks 1-26 and for all), and `completeness` (per class counts, per task and in total). New tasks do not enter the C7 keys.

### 7. Pure module and tests

`bench/completeness.ts` holds the answer parsers, the oracle diff and the notes check, with no process or file access. Unit tests in `test/bench/completeness.test.ts` use recorded outputs from `tokens.json` and small made-up cases (comment hit, same-name symbol, stale note, header mismatch). `bench/tokens.ts` stays the only script that runs servers and `rg`.

### Decisions without the user

- Turns as a second metric next to requests (decision 1). Not asked for by D3, but cheap, and `one-call-answers` needs it.
- The notes file as the gate, at file level (decision 3).
- The oracle covers the whole workspace, so click `tests/` and hono's other folders count. The C7 baselines still search `src` only; they are not changed, only checked.
- An unexplained miss or a stale note makes the run exit with an error, like the schema budget.
- A real miss found by the first run is written as `known-miss` with its cause, so the run passes, and is reported to the user. It is not fixed in this change.
- New tasks 27-30, including the `tse` repo (decision 5), outside the C7 summary keys.
- `tokens.ts` keeps its name and its results file; the new fields are added to the same JSON.
- README unchanged; `docs/BENCHMARKS.md` gets the new columns and a completeness section.
- No CI job for the bench.
- Made while building:
  - In the JSON, `flows.groot` and `flows.baseline` hold tokens, requests and turns only; their steps are the existing `groot` and `baseline` arrays, so the steps are not stored twice.
  - The oracle runs before the groot flow, as `rg -n -w` (same file set as `rg -l -w`, plus the lines for the report), because an applied rename changes the files.
  - `totals` also stays over tasks 1-26, like the four C7 keys.
  - A text-search note is followed with one `rg -w` over the named files, or over the workspace when the note says `+N more`; the files it finds count as `named`.
  - Tasks 27-28: the baselines search the whole copy (the layouts are spread over it); task 28 (a dry run) is compared with the same `rg`, not with Reads and Edits. Tasks 29-30: `rg --type ts` over `packages`.
  - Notes for a task that ran but has no completeness check fail the run, like stale notes.
  - Found files where `rg` has more lines than groot has refs are printed (information only); the others are not, to keep the report short.
- First-run findings: the click lead held only in part. `include` is one cause; the other is that groot's engine settings turn off basedpyright's `autoSearchPaths`, so `import click` in `tests/` does not resolve at all (even in `tests/typing`, which `include` covers). A second miss showed up on task 27-28: `scripts/check.mjs`. Both are `known-miss` entries and the `fix-missed-refs` item in D3.

## Risks / Trade-offs

- [The first review of `rg`-only files is long (up to about 40 files for one hono task, plus click and tse).] → The run prints the lines; reasons can be short ("comment", "other symbol `x.mergePath`"). It is done once per pinned SHA.
- [A reviewer marks a real miss as `not-a-ref`.] → Every entry needs a reason that names what the hit is; the PR review spot-checks them; known misses are listed apart.
- [Partial misses inside a found file are not gated.] → Per-file line counts are printed; a big gap is visible. Line-level gating can come later if needed.
- [Following `not searched` notes could change C7 numbers if a note appears.] → The spec requires the C7 numbers to stay equal; the run on the pinned clones is compared with the committed JSON before merge. If a note does appear, the difference is reported, not hidden.
- [The parser of groot's text output breaks when a format changes.] → The header check fails the run loudly; goldens already lock the formats.
- [`tse` adds run time and a large setup.] → Optional, skipped without the clone, same as hono and click.
- [`rg -w` misses uses under another name (`export { a as b }`).] → Those files show as groot-only (information). The oracle is a superset for the original name only; that limit is written in BENCHMARKS.md.

## Open Questions

For the user (they touch the locked order, scope or positioning; not decided here):

- **Real misses found by the first run (decided by the user on 2026-11-30).** Confirmed silent misses (likely click `tests/` for `Context`: click's `[tool.pyright] include = ["src", "tests/typing"]` keeps basedpyright from loading `tests/*.py`) are recorded here as `known-miss`. A `fix-<name>` item for them goes into D3 right after `bench-v2`, before `server-handle-split`. This change does not fix them.
- **Headline metric.** Should `docs/BENCHMARKS.md` (and later the README) lead with requests and completeness instead of tokens? That is the D4 positioning question; this change keeps tokens first and waits for `ab-test`.
