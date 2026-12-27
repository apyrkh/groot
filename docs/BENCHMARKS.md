# Benchmarks

Since 2026-12-05 groot has one API: a command line, sent through the `groot` shell command or through the MCP tool `groot` (see `openspec/changes/archive/2026-12-05-mcp-sync`). The first sections below are measured on that API. Every section that was measured on the 10 typed MCP tools of 0.6 says so in its heading. Those numbers are history: they are kept as they were, and no total adds old and new rows.

Python and Java support was removed on 2026-12-05 by the owner's decision (change `remove-frozen-languages`): the Python and Java rows and notes below are history, and the bench scripts no longer run those tasks.

## Session cost

What an MCP client puts into the model's context once per session (`bun bench/tokens.ts`; gpt-tokenizer o200k_base, a proxy):

| Part | Tokens | Note |
|---|---|---|
| `tools/list` (2 tools: `groot`, `groot_status`) | 194 | budget 250; the run fails above it |
| server `instructions` (the MCP form of the block, plus the language server lines) | 638 | 2251 characters on a TypeScript workspace |
| Sum | 832 | counted once in every total "with the session cost" below |

The typed tools cost 1280 tokens for `tools/list`, plus a guide of about 290 tokens (history, see below). Since 0.9.0 groot has no tool schema: the cost per session is the instructions block (`groot instructions`, 584 tokens on 2026-12-10).

## Tokens

Question: how many tokens does an agent spend on one navigation task with groot, compared with `grep + read`?

Each groot step is one command line of the `groot` shell command (up to 0.8.1: sent to the MCP tool `groot`; the table rows below are from that MCP run). A flow starts from the symbol name, as the baseline does. It uses a place (`<file>:<line>`) only when the task gives one (a call site), or after groot listed several matches: then the list and the second call are both counted (tasks 7, 9, 21, 29, 34, 37 have more than one request; in tasks 9, 29, 34 and 37 the first one is the list). Counted per step: the call as the agent types it (`groot <command>`) and the answer text.

Run of 2026-12-10 over the shell command (`bun bench/tokens.ts`, `bench/results/tokens.json`; the MCP run is kept as `tokens-mcp.json`): tasks 1-26 cost 3541 tokens for groot against 21892 for the baseline; with the instructions block once (584 tokens) that is 4125 against 21892 (5.31x fewer). All 21 tasks of the second set: 7118 tokens (25 requests) against 27816 (36 requests), 3.91x fewer. The one-call tasks: 894 against 3829. The numbers differ a little from the MCP run because a call is now a shell line, not MCP JSON.

| # | Task | Repo | groot commands | groot | Baseline | Baseline / groot | groot req / turns | Baseline req / turns |
|---|---|---|---|---|---|---|---|---|
| 1 | definition of `add` from a call site | single | `def add src/index.ts:3 --no-body` | 40 | 95 | 2.38x | 1 / 1 | 1 / 1 |
| 2 | type of `add` at a call site | single | `hover add src/index.ts:3` | 26 | 154 | 5.92x | 1 / 1 | 2 / 2 |
| 3 | all references of `computeTotal` across 3 packages | monorepo | `refs computeTotal` | 165 | 160 | 0.97x | 1 / 1 | 1 / 1 |
| 4 | diagnostics after changing a return type (2 affected files) | single | `check src/math.ts src/index.ts src/other.ts` | 57 | 34 | 0.60x | 1 / 1 | 1 / 1 |
| 5 | rename `computeTotal` to `sumItems` across 3 packages | monorepo | `rename computeTotal sumItems` | 92 | 487 | 5.29x | 1 / 1 | 9 / 3 |
| 6 | definition of `compose` from a call site | hono | `def compose src/hono-base.ts:469 --no-body` | 41 | 211 | 5.15x | 1 / 1 | 1 / 1 |
| 7 | type of the imported `getPath` function at a use site | hono | `hover getPath src/hono-base.ts:192` → `hover getPath src/hono-base.ts:192:59` | 96 | 682 | 7.10x | 2 / 2 | 3 / 3 |
| 8 | all references of class `HTTPException` | hono | `refs HTTPException` | 551 | 2052 | 3.72x | 1 / 1 | 1 / 1 |
| 9 | all references of `mergePath` (two functions share the name) | hono | `refs mergePath` → `refs mergePath src/utils/url.ts:187` | 225 | 1161 | 5.16x | 2 / 2 | 1 / 1 |
| 10 | diagnostics after changing `getPath` return type (1 changed file, 1 dependent) | hono | `check src/utils/url.ts src/hono-base.ts` | 254 | 273 | 1.07x | 1 / 1 | 1 / 1 |
| 11 | diagnostics in a noisier small project (21 old errors, 9 clean files) | single+ | `check src/math.ts src/index.ts src/other.ts src/legacy1.ts src/legacy2.ts src/legacy3.ts src/util1.ts src/util2.ts src/util3.ts src/util4.ts src/util5.ts src/util6.ts src/util7.ts` | 599 | 634 | 1.06x | 1 / 1 | 1 / 1 |
| 12 | outline of a 564-line file (`hono-base.ts`) vs Read of the whole file | hono | `outline src/hono-base.ts` | 324 | 6238 | 19.25x | 1 / 1 | 1 / 1 |
| 13 | outline of a 798-line file (`context.ts`) vs Read of the whole file | hono | `outline src/context.ts` | 709 | 8412 | 11.86x | 1 / 1 | 1 / 1 |
| 14 | `brief` of `compose` vs definition + hover + references | hono | `brief compose src/hono-base.ts:469` | 147 | 418 | 2.84x | 1 / 1 | 3 / 1 |
| 15 | `brief` of class `HTTPException` vs definition + hover + references | hono | `brief HTTPException` | 124 | 776 | 6.26x | 1 / 1 | 3 / 1 |
| 16 | find class `HTTPException` by name (no file known) | hono | `symbols HTTPException` | 69 | 45 | 0.65x | 1 / 1 | 1 / 1 |
| 17 | find function `mergePath` by name (no file known) | hono | `symbols mergePath` | 72 | 74 | 1.03x | 1 / 1 | 1 / 1 |
| 18 | definition of `augment_usage_errors` from a call site | click | `def augment_usage_errors src/click/core.py:933 --no-body` | 40 | 60 | 1.50x | 1 / 1 | 1 / 1 |
| 19 | type and docs of `augment_usage_errors` at a call site | click | `hover augment_usage_errors src/click/core.py:933` | 61 | 385 | 6.31x | 1 / 1 | 2 / 2 |
| 20 | all references of class `ClickException` | click | `refs ClickException` | 185 | 158 | 0.85x | 1 / 1 | 1 / 1 |
| 21 | all references of class `Context` | click | `refs Context` → `refs Context --offset 100` | 1979 | 4164 | 2.10x | 2 / 2 | 1 / 1 |
| 22 | outline of a 534-line file (`parser.py`) vs Read of the whole file | click | `outline src/click/parser.py` | 414 | 6100 | 14.73x | 1 / 1 | 1 / 1 |
| 23 | outline of a 1409-line file (`types.py`) vs Read of the whole file | click | `outline src/click/types.py` | 1536 | 15927 | 10.37x | 1 / 1 | 1 / 1 |
| 24 | `brief` of class `ClickException` vs definition + hover + references | click | `brief ClickException` | 81 | 246 | 3.04x | 1 / 1 | 3 / 1 |
| 25 | find class `BadParameter` by name (no file known) | click | `symbols BadParameter` | 22 | 32 | 1.45x | 1 / 1 | 1 / 1 |
| 26 | rename `apply_discount` to `discounted` across 3 files | python | `rename apply_discount discounted` | 66 | 457 | 6.92x | 1 / 1 | 7 / 3 |
| 27 | all references of `computeTotal`, tests in 4 unknown layouts | layouts | `refs computeTotal` | 169 | 350 | 2.07x | 1 / 1 | 1 / 1 |
| 28 | rename `computeTotal` dry run, tests in 4 unknown layouts | layouts | `rename computeTotal sumItems --dry-run` | 173 | 350 | 2.02x | 1 / 1 | 1 / 1 |
| 29 | all references of `getParserServices` (barrel re-export, 3 packages) | tse | `refs getParserServices` → `refs getParserServices packages/utils/src/eslint-utils/getParserServices.ts:60` → `refs getParserServices packages/utils/src/eslint-utils/getParserServices.ts:60 --offset 100` | 2037 | 3888 | 1.91x | 3 / 3 | 1 / 1 |
| 30 | all references of `isTypeAnyType` (2 packages) | tse | `refs isTypeAnyType` | 561 | 1336 | 2.38x | 1 / 1 | 1 / 1 |

Totals:

- Tasks 1-26: groot 7975 tokens, baseline 49435. With the session cost once: 8807 against 49435 (5.61x smaller). Tasks 1-11 with the session cost: 2978 against 5943 (2x).
- Like for like on references (source lines forced with `--snippets`, as `rg` prints them), tasks 1-26 with the session cost: 13634 against 49435 (3.63x).
- All 30 tasks of the table, with the session cost: 11747 against 55359 (4.71x).
- Requests and turns over tasks 1-26: groot 29 requests in 29 turns, baseline 50 in 34. Over all 30 tasks: groot 35 in 35, baseline 54 in 38.

Notes:

- This is tool output of scripted flows, not whole agent tasks. It says nothing about what a real agent does.
- A name with several matches costs one more request and turn (the list, about 45 to 90 tokens). The typed tools did not pay it, because the scripted flow gave them a file and a line that an agent does not have at the start.
- Task 7 (the type of the third `getPath` on a line) needs two calls: the first answer is for the first match and names the columns of the others; the second call adds the column.
- In tasks 14, 15 and 24 the "baseline" is groot itself: `def --no-body`, `hover` and `refs` against one `brief`.
- Tasks 16, 17 and 20 stay near or below 1.0x, and task 4 below it, as before: `rg` or `tsc` already gives a short answer there.
- Tasks 31-32 (Java, mockito) were not rerun: Java is frozen and its import takes minutes. `bun bench/tokens.ts` ran them only with `BENCH_JAVA=1` (removed with Java on 2026-12-05). Their numbers on the typed tools are in the history section.
- Method (baseline flows, `Read` windows, the tokenizer) is unchanged; see the history section.

### One-call tasks (33-38)

`groot` is one command (`def` prints the body; `brief --body`). `before` is the same command without the body, then a Read of exactly the body's lines. Tasks 34 and 37 start with the list of two `mergePath` matches.

| # | Task | Repo | groot | before | Baseline | groot req / turns | before req / turns | Baseline req / turns |
|---|---|---|---|---|---|---|---|---|
| 33 | body of `compose` from its call site | hono | 407 | 610 | 987 | 1 / 1 | 2 / 2 | 2 / 2 |
| 34 | body and users of `mergePath` | hono | 284 | 330 | 1542 | 2 / 2 | 3 / 3 | 2 / 2 |
| 35 | body of `augment_usage_errors` from its call site | click | 151 | 217 | 385 | 1 / 1 | 2 / 2 | 2 / 2 |
| 37 | which functions use `mergePath` | hono | 225 |  | 1300 | 2 / 2 |  | 1 / 1 |
| 38 | which functions use `augment_usage_errors` | click | 67 |  | 118 | 1 / 1 |  | 1 / 1 |

Over the five tasks: groot 1134 tokens, 7 requests, 7 turns; baseline 4332 tokens, 8 requests, 8 turns. Over tasks 33-35 the `before` flow costs 1157 tokens in 7 requests.

### Completeness

The same check as before (see "Completeness" in the history section for the method), on the 11 tasks whose answer is a set of places (3, 5, 8, 9, 20, 21, 26, 27, 28, 29, 30): 184 oracle files; 170 found, 0 named, 14 explained, 0 known misses, 0 unexplained, 0 groot-only, 0 stale notes. The baselines miss 18 files and list 14 that are not references. The answers by name list the same files as the typed tools did.

## Latency

*Measured over MCP (0.8.1 and earlier); the script `bench/latency.ts` was removed in 0.9.0. The shell cost of one cold call is in `bench/shell-speed.ts`.*

Warm time of a command through the MCP tool `groot` (`bun bench/latency.ts`, 20 runs after one warm-up call, Node 24.18.1, Apple M3 Pro). A name alone is resolved first (a symbol search), then answered; both are in the time. A place after the name skips the search.

| Repo | Command | p50 ms | p95 ms | max ms |
|---|---|---|---|---|
| single | `def add src/index.ts:3 --no-body` | 1 | 2 | 2 |
| single | `hover add src/index.ts:3` | 1 | 4 | 4 |
| single | `refs add` | 16 | 37 | 37 |
| single | `refs add src/math.ts:1` | 8 | 12 | 12 |
| single | `check src/index.ts src/math.ts` | 2 | 8 | 8 |
| single | `rename add plus src/math.ts:1 --dry-run` | 8 | 15 | 15 |
| monorepo | `def computeTotal packages/app-a/src/index.ts:3 --no-body` | 1 | 3 | 3 |
| monorepo | `hover computeTotal packages/app-a/src/index.ts:3` | 1 | 1 | 1 |
| monorepo | `refs computeTotal` | 17 | 19 | 19 |
| monorepo | `refs computeTotal packages/core/src/index.ts:1` | 9 | 10 | 10 |
| monorepo | `check packages/app-a/src/index.ts packages/core/src/index.ts` | 2 | 7 | 7 |
| monorepo | `rename computeTotal sumItems --dry-run` | 17 | 20 | 20 |
| hono | `def compose src/hono-base.ts:469 --no-body` | 1 | 2 | 2 |
| hono | `def compose src/hono-base.ts:469` | 12 | 20 | 20 |
| hono | `hover compose src/hono-base.ts:469` | 1 | 1 | 1 |
| hono | `refs HTTPException` | 94 | 135 | 135 |
| hono | `refs HTTPException src/http-exception.ts:46` | 61 | 91 | 91 |
| hono | `brief HTTPException` | 57 | 77 | 77 |
| hono | `brief HTTPException src/http-exception.ts:46` | 30 | 40 | 40 |
| hono | `outline src/hono-base.ts` | 1 | 3 | 3 |
| hono | `symbols HTTPException` | 29 | 35 | 35 |
| hono | `at src/hono-base.ts:469 --no-body` | 1 | 3 | 3 |
| hono | `grep -F mergePath src --limit 20` | 43 | 54 | 54 |
| hono | `check src/hono-base.ts src/utils/url.ts` | 4 | 11 | 11 |
| hono | `rename mergePath joinPath src/utils/url.ts:187 --dry-run` | 44 | 49 | 49 |
| click | `def augment_usage_errors src/click/core.py:933 --no-body` | 2 | 2 | 2 |
| click | `impl ClickException src/click/exceptions.py:35` | 19 | 24 | 24 |
| click | `hover augment_usage_errors src/click/core.py:933` | 1 | 2 | 2 |
| click | `refs ClickException` | 49 | 55 | 55 |
| click | `refs ClickException src/click/exceptions.py:35` | 26 | 29 | 29 |
| click | `refs Context src/click/core.py:236` | 37 | 40 | 40 |
| click | `check src/click/exceptions.py src/click/parser.py` | 2 | 3 | 3 |
| click | `rename ClickException ClickError src/click/exceptions.py:35 --dry-run` | 24 | 521 | 521 |
| click | `outline src/click/core.py` | 3 | 4 | 4 |
| click | `brief ClickException src/click/exceptions.py:35` | 23 | 30 | 30 |
| click | `symbols BadParameter` | 25 | 32 | 32 |

A command by name costs about one symbol search more than the same command with a place (hono: `refs HTTPException` 94 ms against 61 ms; `symbols HTTPException` alone 29 ms). The click rows run on basedpyright (Python, frozen).

## Output size against the shell way

The S16 comparison again, on the built `groot` command (`bun bench/shell-check.ts`): hono at the pinned commit, 5 symbols with their file given, o200k_base tokens.

| Symbol | `groot refs` | `rg -n` | `rg -nw` | `groot def` | `cat` of the file |
|---|---|---|---|---|---|
| `mergePath` | 159 | 1150 | 1150 | 141 | 2897 |
| `compose` | 207 | 2831 | 2011 | 392 | 522 |
| `HonoRequest` | 299 | 1621 | 1621 | 472 | 3890 |
| `parseBody` | 222 | 2177 | 2177 | 152 | 2123 |
| `getCookie` | 188 | 1044 | 686 | 184 | 1121 |
| Sum | 1075 | 8823 | 7645 | 1341 | 10553 |

`groot refs` prints 8.2x fewer tokens than `rg -n` (7.1x fewer than `rg -nw`), and `groot def` 7.9x fewer than `cat` of the defining file. This is output size only. `rg -n` also prints the source lines, and `cat` the whole file; an agent that reads a window with `sed -n` pays less than `cat`.

## `groot check`, cold

A new `groot` process per call (5 runs each, `bun bench/shell-check.ts`): the time holds the start of the language server, the load of what the files import, and the type check. All runs ended with exit 0 and a `clean:` answer.

| Repo | TypeScript of the workspace | Files | Median s | Min s | Max s |
|---|---|---|---|---|---|
| groot | 7.0.2 | 1 | 0.12 | 0.12 | 0.20 |
| groot | 7.0.2 | 5 | 0.15 | 0.14 | 0.22 |
| hono | 6.0.3 | 1 | 1.74 | 1.72 | 1.86 |
| hono | 6.0.3 | 5 | 3.75 | 3.70 | 3.88 |
| typescript-eslint | 6.0.2 | 1 | 1.87 | 1.73 | 1.91 |
| typescript-eslint | 6.0.2 | 5 | 5.43 | 5.11 | 8.04 |

- On a TypeScript 7 workspace (this repo) the check comes from the one tsgo server.
- hono and typescript-eslint are below TypeScript 7 (their own 6.0.x), so diagnostics come from a second server (`typescript-language-server` with the workspace TypeScript), which starts slower. Both rows are that case; no other workspace below TypeScript 7 was measured.
- The longest run was 8.0 s, so the 30 s wait of a one-shot check is kept: it leaves room for a larger project, and a check that does not finish says so and never prints `clean`.
- Over MCP (0.8.1 and earlier) the server stayed loaded: `check` of 2 files took 2-4 ms warm (the latency table).

## Not measured again

- The agent A/B campaigns. The harness (`bench/ab/`) names the new tool and the new instructions block so that it runs; no campaign was run on the command API.
- The Java tasks 31-32 and every other Java number.
- The `outline` first-call numbers and the Python and Java notes of the old latency section.

# History: measured on the 10 typed tools

Everything from here to "Duplicate servers" was measured with the typed MCP tools of 0.6 (`lsp_references`, `lsp_definition`, `symbol_brief` and the others), addressed by `file + line + symbol`. Those tools are gone. The raw results are `bench/results/tokens-typed-tools.json` and `bench/results/latency-typed-tools.json`.

## Tokens of the typed tools (measured on the 10 typed tools)

Question: how many tokens does an agent spend on one navigation task with groot, compared with `grep + read`?

| #   | Task | Repo | groot | Baseline | Baseline / groot | groot req | groot turns | Baseline req | Baseline turns |
| --- | ---- | ---- | ----- | -------- | ---------------- | --------- | ----------- | ------------ | -------------- |
| 1 | definition (call site) | single | 42 | 95 | 2.26x | 1 | 1 | 1 | 1 |
| 2 | type / hover | single | 31 | 154 | 4.97x | 1 | 1 | 2 | 2 |
| 3 | references, cross-package | monorepo | 178 | 160 | 0.90x | 1 | 1 | 1 | 1 |
| 4 | diagnostics after an edit | single | 61 | 34 | 0.56x | 1 | 1 | 1 | 1 |
| 5 | rename across 3 packages | monorepo | 109 | 487 | 4.47x | 1 | 1 | 9 | 3 |
| 6 | definition (call site) | hono | 43 | 211 | 4.91x | 1 | 1 | 1 | 1 |
| 7 | type / hover of an imported function | hono | 39 | 682 | 17.49x | 1 | 1 | 3 | 3 |
| 8 | references, class (69 refs, 1 page) | hono | 564 | 2052 | 3.64x | 1 | 1 | 1 | 1 |
| 9 | references, name shared by 2 functions | hono | 179 | 1161 | 6.49x | 1 | 1 | 1 | 1 |
| 10 | diagnostics after an edit | hono | 257 | 273 | 1.06x | 1 | 1 | 1 | 1 |
| 11 | diagnostics, noisier small project (21 old errors, 9 clean files) | single+ | 613 | 634 | 1.03x | 1 | 1 | 1 | 1 |
| 12 | outline of a 564-line file vs Read of the whole file | hono | 322 | 6238 | 19.37x | 1 | 1 | 1 | 1 |
| 13 | outline of a 798-line file vs Read of the whole file | hono | 707 | 8412 | 11.90x | 1 | 1 | 1 | 1 |
| 14 | symbol_brief of `compose` vs definition + hover + references | hono | 152 | 431 | 2.84x | 1 | 1 | 3 | 1 |
| 15 | symbol_brief of class `HTTPException` vs definition + hover + references | hono | 136 | 810 | 5.96x | 1 | 1 | 3 | 1 |
| 16 | find class `HTTPException` by name, no file known (`lsp_workspace_symbol` vs one declaration `rg`) | hono | 70 | 45 | 0.64x | 1 | 1 | 1 | 1 |
| 17 | find function `mergePath` by name, no file known (same) | hono | 73 | 74 | 1.01x | 1 | 1 | 1 | 1 |
| 18 | definition of `augment_usage_errors` from a call site | click | 42 | 60 | 1.43x | 1 | 1 | 1 | 1 |
| 19 | type and docs of `augment_usage_errors` at a call site | click | 66 | 385 | 5.83x | 1 | 1 | 2 | 2 |
| 20 | references, class `ClickException` (15 refs) | click | 199 | 158 | 0.79x | 1 | 1 | 1 | 1 |
| 21 | references, class `Context` (2 pages) | click | 2003 | 4164 | 2.08x | 2 | 2 | 1 | 1 |
| 22 | outline of a 534-line file (`parser.py`) vs Read of the whole file | click | 412 | 6100 | 14.81x | 1 | 1 | 1 | 1 |
| 23 | outline of a 1409-line file (`types.py`) vs Read of the whole file | click | 1534 | 15927 | 10.38x | 1 | 1 | 1 | 1 |
| 24 | symbol_brief of class `ClickException` vs definition + hover + references | click | 94 | 283 | 3.01x | 1 | 1 | 3 | 1 |
| 25 | find class `BadParameter` by name, no file known (`lsp_workspace_symbol` vs one declaration `rg`) | click | 23 | 32 | 1.39x | 1 | 1 | 1 | 1 |
| 26 | rename across 3 files (Python fixture) | python | 83 | 457 | 5.51x | 1 | 1 | 7 | 3 |
| 27 | references, tests in 4 unknown layouts (generated) | layouts | 182 | 350 | 1.92x | 1 | 1 | 1 | 1 |
| 28 | rename dry run, tests in 4 unknown layouts (generated) | layouts | 192 | 350 | 1.82x | 1 | 1 | 1 | 1 |
| 29 | references of `getParserServices` (barrel re-export, 75 files, 2 pages) | tse | 1977 | 3888 | 1.97x | 2 | 2 | 1 | 1 |
| 30 | references of `isTypeAnyType` (2 packages, 1 page) | tse | 577 | 1336 | 2.32x | 1 | 1 | 1 | 1 |
| 31 | references of interface `MockMaker` (Gradle, 24 subprojects, 115 refs, 2 pages) | mockito | 1574 | 6031 | 3.83x | 2 | 2 | 1 | 1 |
| 32 | references of class `Mockito` (1275 refs in 366 files, 13 pages) | mockito | 16927 | 107151 | 6.33x | 13 | 2 | 1 | 1 |

Total over tasks 1-11: groot 2170 tokens, baseline 5943 tokens (2.7x fewer). With the two `outline` tasks (12-13), which compare with a whole-file Read and so weigh a lot: groot 3198, baseline 20593 (6.4x fewer). With the two `symbol_brief` tasks (14-15), which compare with three groot calls: groot 3457, baseline 21488 (6.2x fewer). With the two `lsp_workspace_symbol` tasks (16-17), which are about a tie: groot 3617, baseline 21607 (6.0x fewer). groot also costs a one-time tool schema of 1161 tokens (nine tools; budget 1800, checked by a test and by the benchmark) per session; it was 1116 before `one-call-answers` (`body` on two tools, a longer `lsp_references` description). With it, tasks 1-11 cost 3295 tokens against 5943 (1.80x fewer), and all 26 tasks cost 9207 against 49525 (5.38x fewer; 5.7x before `one-call-answers` and 6.0x before `fix-missed-refs`, see below). The token numbers of tasks 1-17 in the sentences above are from before `one-call-answers`; the table has the current ones. The `release-v0-2` change trimmed the schema from 1236 tokens by shortening argument and tool descriptions only (no task or baseline changed; `file` still says workspace-relative, `symbol` still says ±3 lines), which moved the tasks 1-11 ratio from 1.74x to 1.81x. The schema pays off after a few tasks, not on one. In v0.7 (10 tools: `lsp_move_file` added in v0.5, `lsp_fix_imports` removed) the schema is 1280 tokens (same count as the benchmark, 2026-12-04); with it, all 26 tasks cost 9312 against 49519 (5.32x fewer). The task outputs are those of the last full run (2026-12-04, on the default engine tsgo; the runs before used ts-ls, so tasks 2, 7, 8, 12-16 and 29 moved by a few tokens, and the baseline of tasks 14-15 by 2-4; the Java tasks 31-32 ran too, so their rows are current, with the page of 100).

Like for like (the reference tasks 3, 8, 9, 20 and 21 counted with snippets on, as in v0.1, so that positions instead of lines do not inflate the ratio): all 26 tasks cost 14140 tokens with the schema (3.50x fewer; 13054 and 3.8x before `one-call-answers`, whose names add to every snippet line). The narrow tasks 1-11 slice costs 4888 with the schema (1.22x) and 3608 without it (1.65x; v0.1 did not count the schema). Only outputs are counted extra, because v0.1 calls had no `snippets` argument; tasks 8 and 9 then match their v0.1 sizes (1547 and 665), and tasks 3 and 20 (10 refs or fewer) add nothing. `bun bench/tokens.ts` prints these numbers (`summary` in `bench/results/tokens.json`).

Python tasks (18-26, `python-provider`; basedpyright 1.40.2, `pallets/click` at a pinned commit, and the Python fixture for the rename): groot 3849 tokens, baseline 27530 (7.2x fewer, no schema; the schema is the same 1116 tokens, because a provider adds no tool). Without the two `outline` tasks and the rename task (22, 23, 26), the six lookups cost 1820 against 5046 (2.8x). The tasks 1-17 numbers did not change (3617 against 21607), so the tasks 1-11 ratio is the 1.81x above. Task 20 loses to `rg` for the same reason as task 3: the name is unique and short.

Requests and turns (`bench-v2`): a request is one tool call (every page, every repeat call, every `rg`, Read and Edit). A turn is one round of calls that go out together. Over tasks 1-26, groot makes 27 requests in 27 turns (34 in 28 before the page of 100), the baseline 50 requests in 34 turns. groot needs more than one request only for paged references (task 21: page 2 goes out in turn 2). The baseline needs more for a type (rg, then Read), for rename (rg, Reads, Edits: 3 turns) and for `symbol_brief` (3 requests in 1 turn, so the brief saves requests but not waits). These numbers are for the scripted flows below, not for a live agent.

Tasks 27-30 (`bench-v2`) are outside the C7 numbers above: groot 2959 tokens, baseline 5924 (3097 before `one-call-answers`). Over all 30 tasks, with the schema once: groot 12166 tokens, 32 requests, 32 turns; baseline 55449 tokens, 54 requests, 38 turns (4.56x fewer tokens; `summary.v2` in the JSON; 11679 tokens, 44 requests, 34 turns before `one-call-answers`). Tasks 27-28 run on a copy of the monorepo fixture that the script makes, with a test file in four layouts that the TS provider does not know by name: `packages/app-a/test/` with a `tsconfig.test.json` that nothing links, `packages/app-b/src/__tests__/` left out of its `tsconfig.json`, a root `e2e/` folder with its own `tsconfig.json`, and a root `scripts/check.mjs`. Their baselines search the whole copy, and task 28 (a dry run) is compared with the same `rg`. Tasks 29-30 run on `typescript-eslint` (the S1 and S4 repo, at a pinned commit); their baselines are `rg -w` over `packages` with the same TypeScript globs as the oracle. No task showed a `not searched` note, so no groot flow had a repeat call.

`one-call-answers` (D3 item 6) changed references in two ways: the default page is 100 (was 30), and each reference names its enclosing function or member (`src/hono-base.ts  31:36 · basePath 271:24`; `in main:` before a snippet). Every token change of tasks 1-30, against the `java-provider` run:

- Task 3 (monorepo, snippets on): 166 → 178. Each use line gets `in totalA:` and the like; import lines get no name.
- Task 8 (hono, `HTTPException`, 69 refs): 637 → 576, 3 → 1 requests, 2 → 1 turns. One page instead of three (no repeated header, call and paging line) pays for the names.
- Task 9 (hono, `mergePath`): 166 → 179. Names only (`basePath`, `#addRoute`, …).
- Task 14 (`symbol_brief` of `compose`): 137 → 139; the `uses:` items get names. Its baseline (definition + hover + the first references page) 386 → 435: names on that page.
- Task 15 (`symbol_brief` of `HTTPException`): 122 → 129 (names in `uses:`). Its baseline 509 → 812: the first references page now holds all 69 refs, with names.
- Task 20 (click, `ClickException`, 15 refs): 163 → 199. Names only; a Python class is used as a type in many functions, so most references start a new run.
- Task 21 (click, `Context`, 195 refs): 1443 → 2003 (+39%), 7 → 2 requests, turns stay 2. Two pages instead of seven save about 330 tokens; the names cost about 890 (`Context` is a type annotation in 124 functions, and 31 of their names repeat in their file, so they are qualified: `Context.invoke`). This is the worst case seen.
- Task 24 (`symbol_brief` of `ClickException`): 83 → 94. The doc line is now the docstring's first line; before, basedpyright's markdown rule (`---`) after the signature was taken as the doc line (a fix of this change). Its baseline 247 → 283: names on the references page.
- Task 27 (layouts): 159 → 182. Names only.
- Task 29 (tse, `getParserServices`, 75 files): 2158 → 2008, 6 → 2 requests. Task 30 (tse, `isTypeAnyType`): 588 → 577, 2 → 1 requests and turns.
- All other tasks: no change. The Java tasks 31-32 were not run (battery; jdtls not started). `bench/results/tokens.json` keeps their rows from the `java-provider` run, marked with `earlierRun` (they predate the page of 100 and the enclosing names), so their numbers above are from that run too.

The first run of this change opened every file it asked for names and kept it open. A page of 100 refs then filled the 50-document limit, and task 17 (`lsp_workspace_symbol`) answered with "the open-file limit is reached" (73 → 96 tokens). Files opened for symbols are now closed right after the answer (see Latency); task 17 is back to 73.

`fix-missed-refs` (D3 item 2) made references and rename find files they missed before (see Completeness). Every token change of tasks 1-30, against the `bench-v2` run:

- Task 20 (click, `ClickException`): 181 → 163. The answer now lists the 4 test files (9 → 15 refs in 8 files). Above 10 refs the auto snippets turn off, so positions replace source lines and the answer gets shorter. With snippets (like for like) it grows from 181 to 304.
- Task 21 (click, `Context`): 995 → 1443, 5 → 7 requests (3 → 7 pages of 30; turns stay 2). The answer now lists the 14 test files (195 refs in 22 files). The step opens the 12 test files outside click's pyright `include` (exactly the 12-file cap), and `autoSearchPaths` resolves `import click` in the 2 `tests/typing` files.
- Task 24 (`symbol_brief` of `ClickException`): 69 → 83. The count line says 15 refs in 8 files, and a test caller is added. Its baseline (definition + hover + the first page of references) goes from 265 to 247, because that page now has positions instead of source lines (more than 10 refs).
- Tasks 27 and 28 (layouts): 145 → 159 and 177 → 192. Each answer adds `scripts/check.mjs` (2 refs, 2 edits).
- Task 16 (hono, `lsp_workspace_symbol`): same tokens (87). The note says `(searched 18 of 32 projects …)` instead of 23. The 6 folders with a `tsconfig.json` and no `package.json` are now groups of their own. 3 of them (`runtime-tests/fastly`, `runtime-tests/node`, `runtime-tests/workerd`) hold both test and other files, so they count twice: 9 new groups.
- All other tasks: no change.

v0.1 for comparison: tasks 1-10 cost 2968 tokens against 5309 (1.8x), with a 948-token schema. The `token-tweaks` change moved task 8 from 1547 to 637 and task 9 from 665 to 166 (compact references), and task 4 from 63 to 61.

Method:

- 37 fixed tasks (1-35, 37, 38), run by `bun bench/tokens.ts`. Raw output of every call, the schema size and the totals are in `bench/results/tokens.json`. The C7 numbers (`totals` and the four keys `tasks1to11`, `tasks1to11LikeForLike`, `all`, `allLikeForLike` in `summary`) cover tasks 1-26 only, so they stay comparable with earlier runs.
- Tasks 1-5 and 11 run on the test fixtures (a single package, a monorepo, and a copy of the single package with extra files). Tasks 6-10 and 12-17 run on `honojs/hono` at a pinned commit (see `spikes/README.md`). Tasks 18-25 run on `pallets/click` at a pinned commit, task 26 on the Python fixture. Tasks 27-28 run on a generated copy of the monorepo fixture, tasks 29-30 on `typescript-eslint` at a pinned commit. The script checks the commits, and starts the Python server from `GROOT_PY_SERVER_PATH` (default: the repo's `basedpyright` dev dependency). Click is read as source and not installed. The script checks each clone only when it exists, so a missing clone skips its tasks.
- Count = the call text plus the output text, for every step, on both sides. For groot, the call text is the tool name and its JSON arguments.
- Each task has two flows, `groot` and `baseline`, with tokens, requests and turns (`flows` in each result; its steps are the `groot` and `baseline` arrays). Each step has its tool and its turn. The turn rule: a step starts a new turn only when it needs an earlier output (a file list from `rg`, a total from a page header, a file that an Edit must read first). So paged references take 2 turns (page 1, then the other pages together), the rename baseline 3 (`rg`, Reads, Edits), the type baseline of task 7 3 (`rg`, `rg` in the imported file, Read), and the `symbol_brief` baseline 1 (three independent calls).
- The groot flow does what the answer says to reach a full answer: it pages to the end, and when the answer ends with `not searched:` lines it repeats the call up to the number of calls the note names (each answer in new turns), or runs one `rg -w` over the named files when the note says to search them as text (over the workspace when some files are not named). These calls count.
- The tokenizer is `gpt-tokenizer` (o200k_base). It is a proxy: Claude's tokenizer is different, so the absolute numbers are not Claude tokens. Use the ratios.
- The baseline is a scripted, careful agent that gets the same answer as groot with as little reading as it can:
  - definition: `rg -n -w <name>`. The hit line already shows the declaration, which is all groot returns.
  - type: `rg`, then a read of the declaration (the whole file when it has 200 lines or fewer, else 30 lines from the doc comment).
  - references: `rg` only. groot pages through all results (`offset`), and every page is counted. With snippets on, groot gives the same lines as `rg`. With auto snippets off (more than 10 refs in total), groot gives only positions, and `rg` gives the source lines too, so the ratio there is not like for like.
  - diagnostics: `tsc --noEmit` for the project. Its call text is counted as plain text, as before.
  - outline: a Read of the whole file (numbered lines), which is what an agent does to learn what a file holds.
  - symbol_brief: not `rg`. The baseline is what an agent does without it: `lsp_definition`, `lsp_hover` and the first page of `lsp_references` (100 refs since `one-call-answers`, 30 before, with the count), all at the same position. Both sides use groot output, so the ratio shows the gain of one call over three, not of groot over `rg`.
  - lsp_workspace_symbol: one `rg` for the declaration, `(class|interface|type|enum|function|const|let|var|namespace) <name>`. This is a strong but fair baseline: the script already knows the name is a declaration and which keywords start one. Its output line already shows the kind and the location, so no Read is needed after it, and the same `rg` over the whole repo (no `src` given) returns the same lines on hono. It does not cover `export { x as y }`, class members, or a symbol that is declared in a way the regex lacks.
  - rename: `rg`, a read of every file (an edit tool needs it), and one `replace_all` edit per file.
- Not counted: the edit that causes the diagnostics, model reasoning, and the tool schema (reported above, once per session).

Caveats:

- groot loses or ties when `rg` already gives the answer: references of a unique name in a small project (task 3), and diagnostics when `tsc` prints one short error (task 4).
- Task 4 stays below 1.0x by design. `tsc` prints one line and has a very short call. groot's call must name every file, and its answer has a header line. This is no worse than v0.1 (0.54x). groot does not try to beat `rg` and `tsc` on tiny repos; it targets medium and large repos (see "Target" in `docs/project-context.md`).
- Task 11 was sized to show the break-even. It is a copy of the single fixture with 3 old files (7 type errors each) and 7 extra clean files, and the call names all 13 files. groot wins there only because each error line is shorter than a `tsc` line (no repeated path, no `error` word), about 6 tokens per error. The clean files do not help groot: `tsc` prints nothing for them, but groot's call must name them. The `clean:` line only keeps their cost to one line. Estimated from the recorded output, by dropping old error lines on both sides: 6 old errors give about 0.75x, 12 about 0.92x, and groot breaks even at about 18. With fewer old errors, `tsc` is cheaper on a small project.
- Task 11 has errors only, so it does not test the warning cap (10 warnings per file, then `+N more warnings`). The TS fixtures give hints, not warnings, and `tsc` prints neither, so there is no baseline to compare. Formatter goldens lock the cap (`fmt-diag-warnings`, `fmt-diag-warnings-all`).
- Tasks 8 and 9 are not like for like. With more than 10 refs, auto snippets are off: groot returns only positions, while `rg` also returns the source lines. Part of the gain (task 8 from 1.33x to 3.22x, task 9 from 1.75x to 6.99x) comes from returning less text. With the v0.1 form for these two tasks (snippets on, the same lines as `rg`), the 11-task total would be 3579 against 5943 tokens (1.66x), not 2.7x. Each page still repeats the header.
- `lsp_workspace_symbol` is not a token saver against a declaration `rg` (0.52x and 1.01x): it also returns the fuzzy matches (`HTTPExceptionOptions`, `throwHTTPException`) and, on a repo with many projects, a note that some are not loaded yet. Its value is that it needs no regex, no guess of the declaration keyword and no list of source dirs, and that it works for class members and re-exported names. The first call on a cold server also loads one file per project (hono: about 3.7 s for 16 projects); later calls take 10-20 ms.
- groot wins most on types in big files (task 7), on `outline` of big files (tasks 12-13), and on rename (task 5).
- `symbol_brief` gives a count and at most 5 callers or users, not the full list; for all uses the agent still calls `lsp_references`. It is not for tiny files either: three short calls cost about the same. On ts-ls, callers by call hierarchy show up only when every use lies in the declaring project (tsserver does not see other projects, and hono's test files count as another project), so tasks 14-15 print `uses:` (the first use in each file that is not an import line) instead of `callers:`. On tsgo the callers are listed across packages (see the `tsgo-mono-brief-sumall` golden).
- `outline` has no gain on tiny files, where a Read is as cheap. It is for files of about 100 lines or more, and the guide says "large file". It does not list locals of functions, so a Read is still needed for bodies. The baseline Read is the whole file; an agent that already knows where to look reads a window instead, which `outline` then helps to find (its line numbers).
- In task 9 the baseline also lists a second, unrelated `mergePath` and is wrong. groot returns only the right symbol. A real agent would read more to tell them apart; the script does not.
- Small fixtures understate the gain. The baseline cost grows with file size; groot's output does not.
- The baseline is optimistic for grep. A real agent often reads whole files and more files than the script does.

## One-call tasks (33-38) of the typed tools (measured on the 10 typed tools)

Question: do `body` and the enclosing names save requests and turns? Tasks 33-35 compare three flows: `groot` (one call with `body: true`), `before` (the same groot call without `body`, then a Read of exactly the body's lines: optimistic for it, because an agent does not know the lines before the first answer) and `baseline` (`rg -n -w`, then a Read by the bench's read rule). Tasks 37-38 ask which functions use a name; the baseline is `git grep -n -p -w`, which prints the enclosing function line above each hit (a fair "rich" baseline). These tasks are summed only in `summary.oneCall`, so the other totals stay comparable.

| #   | Task | Repo | groot | before | Baseline | groot req / turns | before req / turns | Baseline req / turns |
| --- | ---- | ---- | ----- | ------ | -------- | ----------------- | ------------------ | -------------------- |
| 33 | body of `compose` from its call site (59 lines) | hono | 416 | 612 | 987 | 1 / 1 | 2 / 2 | 2 / 2 |
| 34 | body and users of `mergePath` (`symbol_brief`) | hono | 233 | 256 | 1542 | 1 / 1 | 2 / 2 | 2 / 2 |
| 35 | body of `augment_usage_errors` from its call site | click | 160 | 219 | 385 | 1 / 1 | 2 / 2 | 2 / 2 |
| 37 | which functions use `mergePath` | hono | 179 | | 1300 | 1 / 1 | | 1 / 1 |
| 38 | which functions use `augment_usage_errors` | click | 80 | | 118 | 1 / 1 | | 1 / 1 |

Over the five tasks: groot 1041 tokens, 5 requests, 5 turns; baseline 4332 tokens, 8 requests, 8 turns. Over tasks 33-35, the `before` flow costs 1087 tokens in 6 requests and 6 turns, against 782 tokens in 3 and 3 with `body`. The body is plain lines (no line numbers), so the same lines cost less than through Read, and the answer needs no second turn. Task name addressing (a body by name with no `line`, planned as task 36) is split out to the change `name-addressing`.

## Completeness of the typed tools (measured on the 10 typed tools)

Question: does a references or rename answer list every file that uses the symbol? The benchmark checks this on every task whose answer is a set of places: 3, 5, 8, 9, 20, 21, 26, 27, 28, 29 and 30.

- Oracle: `rg -n -w <name>` over the whole workspace (not only `src`), limited to the language's file globs (TS: the provider's extensions; Python: `*.py`, `*.pyi`), and to files `rg` does not ignore. It runs before the groot flow (a rename changes the files) and is not counted in any flow.
- The groot file set is read from the final answer (all pages, all repeat calls). The parser checks it against the header (`N refs in M files`, `N edits in M files`), so a format change fails the run.
- Each oracle file gets one class:
  - **found**: the answer lists it;
  - **named**: the answer names it as `not searched` (or the text search it asked for finds it);
  - **explained**: `bench/completeness-notes.json` lists it for the task as `not-a-ref`, with a reason that names the hit (a comment, a docstring, a string, the declaration, another symbol with the same name);
  - **known miss**: the notes file lists it as `known-miss`, with the cause;
  - **unexplained**: none of these. The run prints the file with up to 3 `rg` lines and exits with an error.
- A note that no longer matches an `rg`-only file of its task (for example a known miss that groot now finds) is stale, and the run exits with an error until the note is removed.
- Files that groot lists and `rg` does not find (an alias, for example) are printed as groot-only, for information. So are found files where `rg` has more lines than groot has refs (comments, docstrings and the declaration make most of these).
- The baseline flow is checked against the same oracle: its misses (files that use the symbol and that it does not list) and its false hits (explained files it lists) are reported, not gated.

Result over the 11 tasks: 184 oracle files; 171 found, 0 named, 13 explained, 0 known misses, 0 unexplained, 0 groot-only, 0 stale notes. The baselines miss 18 files and list 13 that are not references.

With the Java tasks 31 and 32 (13 tasks, in the `java-provider` run; their rows are kept with `earlierRun` and are not checked again until Java runs): 233 oracle files; 209 found, 24 explained, 0 named, 0 known misses, 0 unexplained. The 3 real misses of S7b are closed:

- Task 32 (`Mockito`, the check limited to `mockito-integration-tests/junit-jupiter-parallel-tests`): `NestedParallelTest.java` and `ParallelBugTest.java` are found. The check is limited to that subproject because about 650 files name `Mockito` only in imports, Javadoc or strings.
- Task 31 (`MockMaker`): `DoNotmockEnforcerTest.java` (extensions-tests) names `MockMaker` only in a block comment, so it is `not-a-ref`. S7b counted it as real because its check saw no comment marker on that line. The other 10 `rg`-only files are Javadoc, comments, strings and the declaration.

The first `bench-v2` run had 20 known misses. `fix-missed-refs` (D3 item 2) removed them all:

- Tasks 20 and 21 (click, Python): 4 and 14 files in `tests/`. groot now sends `autoSearchPaths: true` (a sent `analysis` section without it turned it off, so `import click` in `tests/` did not resolve to `src/click`). Python files that the server does not load (outside the pyright `include`, matched by `exclude`, or under a dot folder) are now opened when they use the name, like the TS test files of v0.2.1: within the 12-file cap, with a `not searched` note and a rename refusal past it. The `rg` baselines still miss these files, because they search `src` only.
- Tasks 27 and 28 (test layouts, TS): `scripts/check.mjs`. A folder with its own `tsconfig.json` or `jsconfig.json` is now a group of its own, and a file that no config owns (here: the root `tsconfig.json` has `files: []`) is opened on its own.

Limits:

- File level only: a file that groot lists but with some uses missing is not caught. The per-file line counts are printed to make a big gap visible.
- `rg -w` finds the original name only. Uses under another name (`export { a as b }`, `import { a as b }`) are not in the oracle; they show up as groot-only.
- Comments, docstrings and strings that hold the name are in the oracle; the notes file explains them once per pinned commit.
- The C7 baselines search `src` (or `packages`) only, so their misses include tests and other folders. They are reported, not changed.
- A plain JS repo with no `tsconfig.json` or `jsconfig.json` anywhere: fixed later (`fix-plain-js-scope`): every file there is opened on its own when it uses the name, up to the open-file limit; past it the rest is named as not searched.
- Committed vendored code that uses the same name is not detected: when the server finds a use there, a rename edits it. The rename answer lists every changed file, so the edit is visible.

## Latency of the typed tools (measured on the 10 typed tools)

Warm p50 per tool is 1-4 ms on the fixtures, and at most 163 ms on hono (references of `HTTPException`: 69 refs in 21 files), on Node 24. Before `one-call-answers` it was at most 33 ms on hono. The names cost the rest: for each file of the page with a reference off an import line, groot opens the file, asks `documentSymbol`, and closes the file again (one file at a time, about 9 ms per file on hono). `symbol_brief` on hono (`HTTPException`, `uses:` with names) is 67 ms. On click, references of `ClickException` take 12 ms (3 before), references of `Context` (a first page of 100 refs, new row) 22 ms, and `symbol_brief` 12 ms (5 before). Some p95 values are now about 500 ms (references and rename dry runs on the fixtures and hono): the calls run back to back, and opening and closing files can make the server report work, so the next call waits the 500 ms quiet time; an agent's calls are seconds apart. On Python (`pallets/click`, basedpyright 1.40.2) it was 1-5 ms for every tool before `one-call-answers`, with `outline`, `symbol_brief`, `lsp_workspace_symbol` and `lsp_definition` with `kind: implementation` (the second `lsp_definition` row) included. These were 515 ms at first: basedpyright reports each references or implementation request as a progress, which made the next call wait a quiet period. The Python engine now tells readiness to ignore that progress (`ignoreProgress`). Raw numbers: `bench/results/latency.json` (`bun bench/latency.ts`). The first call in a project is cold: expect about 1.5 s on hono and up to 8 s on a large monorepo with ts-ls. With the default tsgo engine (from v0.6, medians of 3, macOS) the first call takes 124 ms on hono and 98 ms on typescript-eslint. On a workspace below TypeScript 7 the first `lsp_diagnostics` call starts a second server (ts-ls) and takes about 1.2 s on hono. Numbers: S9 in `docs/history/v0.3-to-v0.6.md`. The tool says "server warming up" and asks you to retry when it takes longer than 15 s.

`outline` does not wait for project loading (it waits only on a server that is importing). First `outline` of 6 new files on a warm server, through the built CLI on Node 24: ts-ls on hono 508-527 ms before, 6-36 ms after; basedpyright on click 507-523 ms before, 2-25 ms after. The outlines were identical before and after. Before, each newly opened file waited the 500 ms open grace of readiness.

## Java (measured on the 10 typed tools; Java is frozen)

### Disk scan per call

jdtls has no file watcher of its own, so before each call groot scans the root for `.java` and build files and sends what changed. Cost of one scan (p50 of 10, after a first scan, Apple M3 Pro, `bun`):

| tree | p50 |
|---|---|
| mockito (1016 `.java`) | 4 ms |
| log4j (2578 `.java`) | 13 ms |
| synthetic, 49 500 `.java` in 990 folders | 91-95 ms |
| synthetic, 36 000 `.java` and 12 000 other files in 3000 deep folders | 98 ms |

A scan of a large tree costs about 100 ms, so a call that comes less than 2 s after the last scan of the same root reuses it (the change reaches jdtls with the next call). The scan stops at 50 000 files; past that, jdtls gets no file events.

### Benchmark tasks (31-32) (measured on the 10 typed tools)

Until Java was removed on 2026-12-05, `bun bench/tokens.ts` ran them only with `BENCH_JAVA=1`, when `spikes/.cache/mockito` is cloned (see `spikes/README.md`) and jdtls is found (`GROOT_JDTLS_PATH` or PATH). Without it the results hold no Java rows: rows of the typed tools are not carried into the results of the command API. The last Java rows are in `bench/results/tokens-typed-tools.json`. `GROOT_JAVA_HOME` is passed on (measured with JDK 25, jdtls 1.63.0). Before the tasks, a warm-up repeats a call until the answer is not "importing"; it is not counted. The first import of mockito took about 30 s here with a warm `~/.gradle`; a first run with an empty `~/.gradle` took 130 s in S7b. For Gradle builds jdtls starts a Gradle daemon; groot passes `-Dorg.gradle.daemon.idletimeout=60000`, so the daemon exits 1 minute after jdtls stops (Gradle's default is 3 h).

### Ready signal

jdtls is ready exactly at its `ServiceReady` message, with no quiet period after it. Checked on mockito with a cold `-data` folder: references of `MockMaker` (36 files) and `Mockito` (366 files) asked right after the first answer that was not "importing" equal the counts asked 10 s later.

### Known limit: references in AssertJ lambdas

jdtls `textDocument/references` misses references inside lambdas whose target type is AssertJ's `ThrowingCallable` (`assertThatThrownBy`, `catchThrowableOfType`; e.g. mockito `ThreadLocalTest`). Lambdas in JUnit `assertThrows` are found. groot cannot fix this; `bench/ab/truth.ts` also prints the text mentions that are not refs, for a by-hand check.

## Agent A/B test (measured on the 10 typed tools)

Question: does a real agent with groot finish real tasks more often, or in fewer requests, tool calls, tokens and $, than the same agent without it? The token benchmark above scripts both flows; this test runs a model. Harness: `bench/ab/` (usage in the header of `bench/ab/run.ts`). Raw transcripts stay in `bench/ab/runs/` (git-ignored); the aggregate is `bench/results/ab-<campaign>.json`.

Arms, two baselines, never pooled:

- `plain`: no MCP server, no guidance, and `rg`/`fd` hidden from the shell (what most users have).
- `plain+groot`: the same, plus groot. The only groot text the agent sees is groot's own MCP instructions.
- `rich`: no MCP server, plus a short generic `rg`/`fd`/line-range guide (`bench/ab/rich-guidance.md`) through `--append-system-prompt`. This is groot's hardest case.
- `rich+groot`: the rich arm plus groot.
- `plain+groot+instr`: `plain+groot`, plus groot's agent instructions block (`skills/groot/agent-instructions.md`) as the project `CLAUDE.md` of the copy, committed before the run. Not in the default set; name it with `--arms`.
- `rich+groot+instr`: `rich+groot` plus the same `CLAUDE.md`. The measurement is in `ab-rerun`.

Isolation: every run is `claude -p` in a fresh copy-on-write copy of a pinned clone under the system temp folder, with `--setting-sources project,local`, `--strict-mcp-config`, `--disable-slash-commands`, the sandbox on, WebFetch and WebSearch off, and `acceptEdits` with `Bash` and `mcp__groot` allowed (anything else is denied, not prompted). The user's login is used as it is; no config file changes. How it was checked: `--probe` runs all six arms against a local fake API (no model call) and asserts no user instruction file, no skills, only the arm's tools, the rich text only in rich arms and groot's instructions only in groot arms and the instructions block only in `+instr` arms; a control without `--setting-sources` fails it. Every real run also checks its start event (MCP servers, tool names, model) against its arm and stops as `invalid` on a mismatch. In groot arms, groot gets its own dev dependency `basedpyright-langserver` through `GROOT_PY_SERVER_PATH`, because the copies have no Python venv (added after the full run; see there).

Tasks (8, on hono, typescript-eslint and click; the details are in `openspec/changes/archive/2026-12-02-ab-test/design.md`, Decision 6): 4 find or explain tasks with an `ANSWER:` block checked against a set or a number, 1 fix and 3 renames checked by script (diff guards, `tsc`, `vitest`, a Python AST check, `pytest`). 5 of 8 have a trap that text search falls into (a name defined twice, an overloaded method, a barrel re-export). `--self-test` proves that every check fails before the work and passes on its reference.

Metrics per task and arm: pass k/n, then the median (min-max) of $, turns (model requests), tool calls, input+cache tokens, output tokens and wall time, and the tool mix. $ is Claude Code's `total_cost_usd` (with a subscription login it is the API-equivalent figure).

Budget: a campaign cap with a ledger that survives restarts; each run gets `--max-budget-usd min(per-run cap, cap - spent - $0.30)`. The full campaign also needs `--confirm-spend`.

### Pilot (2026-12-02) (measured on the 10 typed tools)

`hono-callers` and `hono-rename`, 4 arms, 1 repeat, Claude Code 2.1.334, `sonnet`, effort `medium`, groot 0.2.1. 8 runs, all valid, all pass, $0.49 of the $5 cap, no permission denials. Raw numbers: `bench/results/ab-pilot.json`.

Plain baseline (`plain` vs `plain+groot`):

| task | arm | pass | $ | turns | tool calls | input+cache tokens | output tokens | wall s | groot / rg / grep / Read calls |
|---|---|---|---|---|---|---|---|---|---|
| hono-rename | plain | 1/1 | 0.06 | 5 | 4 | 90,374 | 1,087 | 13 | 0 / 0 / 1 / 0 |
| hono-rename | plain+groot | 1/1 | 0.09 | 6 | 5 | 89,976 | 973 | 14 | 1 / 0 / 2 / 0 |
| hono-callers | plain | 1/1 | 0.05 | 6 | 5 | 102,327 | 1,236 | 13 | 0 / 0 / 3 / 0 |
| hono-callers | plain+groot | 1/1 | 0.05 | 4 | 3 | 67,093 | 691 | 8 | 0 / 0 / 2 / 0 |

Rich baseline (`rich` vs `rich+groot`):

| task | arm | pass | $ | turns | tool calls | input+cache tokens | output tokens | wall s | groot / rg / grep / Read calls |
|---|---|---|---|---|---|---|---|---|---|
| hono-rename | rich | 1/1 | 0.09 | 4 | 3 | 70,694 | 781 | 9 | 0 / 1 / 0 / 0 |
| hono-rename | rich+groot | 1/1 | 0.05 | 5 | 4 | 73,855 | 703 | 11 | 1 / 2 / 0 / 0 |
| hono-callers | rich | 1/1 | 0.05 | 6 | 5 | 103,297 | 1,004 | 12 | 0 / 1 / 0 / 0 |
| hono-callers | rich+groot | 1/1 | 0.05 | 4 | 3 | 70,217 | 834 | 9 | 0 / 1 / 0 / 0 |

What the transcripts show (read by hand):

- Every pass is a real pass. All 8 agents saw that `src/client/utils.ts` has its own `mergePath` and left it alone; 3 of the 4 `hono-callers` answers also named the recursive `mergePath` call, which the check accepts.
- Both groot arms renamed with one `lsp_rename` call (after a `ToolSearch` that loads the deferred tool), then fixed the doc comments and test titles by hand. Both non-groot arms renamed with `perl` after a `sed \b` attempt that does nothing on macOS.
- For `hono-callers`, neither groot arm used groot: one search and a few `sed` reads were enough.
- No plain arm tried `rg`, so the hidden `rg` was never hit; they used `grep -rn` directly.

Caveats:

- 1 repeat per cell: the pilot checks the harness, isolation and cost. It says nothing about groot yet.
- The pilot tasks are the two easiest (hono, one package). The full run adds the monorepo and Python tasks.
- The machine ran on battery, not on power: wall times may be noisier.
- Runs share the API prompt cache. The first run with a new prompt prefix (here the first two runs, `hono-rename` in `plain+groot` and `rich`) wrote about 16k cache tokens and read none; later runs read about 10k from the cache. This adds about $0.03-0.04 to such a run; the token totals do not change. In the full run, the shuffled order and the median over 5 repeats limit the effect.

### Noisy tasks pilot (2026-12-02) (measured on the 10 typed tools)

Five noisy tasks (text search gives many false hits), `plain` arm only, 5 repeats, Claude Code 2.1.334, `sonnet`, effort `medium`. 25 runs, all valid, $1.62. Raw numbers: `bench/results/ab-noisy-pilot.json`.

- `hono-static-callers` (TS): 5/5, $0.037, 3 turns
- `click-invoke-callers` (Python): 5/5, $0.047, 4 turns
- `hono-get-callers` (TS): 5/5, $0.056, 5 turns
- `tse-typename-rename` (TS, rename): 5/5, $0.060, 7 turns
- `mockito-mock-answer` (Java): 0/5 as scored, $0.107, 5 turns. All 5 fails were a wrong check: the agents found `ThreadLocalTest`, which was missing from the expected set. With the fixed check it is 5/5. The JSON keeps the scored 0/5.

Medians per task. Decision (the user, 2026-12-02): no difficulty filter. Correctness is at the ceiling (plain 25/25 here, 37/40 in the full run), and groot's value is efficiency and edit safety. All five tasks are kept (preset `noisy`), and `ab-rerun` measures them with groot. The planned groot sanity runs and a second pilot round were dropped.

### Full run (2026-12-02) (measured on the 10 typed tools)

All 8 tasks, 4 arms, 5 repeats: 160 runs, all valid. Claude Code 2.1.334, `sonnet`, effort `medium`, subscription login. 153 pass, 7 fail. The 160 runs in the results cost $8.28; the campaign spent $10.31, because the ledger also keeps the $ of the 30 superseded runs (see the re-run below). $ is the API-equivalent cost: it counts against plan limits, it is not a bill. Raw numbers and caveats: `bench/results/ab-full.json`.

Re-run of the click groot cells (2026-12-02). In the first pass, groot had no Python language server in the click copies: the copies have no venv, and the harness did not pass `GROOT_PY_SERVER_PATH`. All 9 `lsp_rename` calls in `click-rename` failed with "no Python language server found". The harness now passes groot's own `basedpyright-langserver` (and stops if it is missing). The 30 click cells of the groot arms (`click-callers`, `click-explain`, `click-rename` × `plain+groot`, `rich+groot` × 5) were marked with `--supersede` and run again: 30 valid, 30 pass, $1.93. The tables below hold the re-run; the old records stay in the git-ignored run folder. groot version: 130 runs ran 0.2.1 (ca3b9eb), because the campaign started before the version bump; the 30 re-runs ran 0.3.0 (c86401a), which the JSON's `groot` field shows. The groot source code is the same in both.

Plain baseline (`plain` vs `plain+groot`):

| task | arm | pass | $ | turns | tool calls | input+cache tokens | output tokens | wall s | groot / rg / grep / Read calls |
|---|---|---|---|---|---|---|---|---|---|
| tse-rename | plain | 5/5 | 0.05 (0.04-0.06) | 6 (4-7) | 5 (3-6) | 100,091 (65,305-122,000) | 973 (810-1,309) | 13 (10-17) | 0 / 0 / 16 / 0 |
| tse-rename | plain+groot | 5/5 | 0.06 (0.04-0.06) | 6 (5-7) | 5 (4-6) | 93,194 (84,475-128,423) | 873 (749-1,023) | 13 (12-15) | 2 / 0 / 10 / 0 |
| hono-fix | plain | 5/5 | 0.04 (0.04-0.05) | 6 (6-7) | 5 (5-6) | 82,412 (81,696-102,332) | 770 (720-977) | 12 (10-14) | 0 / 0 / 0 / 0 |
| hono-fix | plain+groot | 5/5 | 0.05 (0.04-0.05) | 6 (4-6) | 5 (3-5) | 84,391 (71,260-86,715) | 833 (624-1,048) | 12 (8-14) | 0 / 0 / 1 / 0 |
| hono-callers | plain | 3/5 | 0.04 (0.04-0.05) | 6 (4-7) | 5 (3-6) | 99,622 (64,665-119,284) | 761 (679-1,223) | 11 (9-14) | 0 / 0 / 11 / 0 |
| hono-callers | plain+groot | 2/5 | 0.04 (0.04-0.05) | 5 (4-6) | 4 (3-5) | 84,272 (66,843-104,308) | 871 (701-1,116) | 10 (10-12) | 0 / 0 / 12 / 0 |
| tse-count | plain | 5/5 | 0.03 (0.02-0.03) | 2 (2-3) | 1 (1-2) | 31,319 (31,157-47,411) | 299 (195-444) | 5 (4-6) | 0 / 0 / 7 / 0 |
| tse-count | plain+groot | 5/5 | 0.03 (0.03-0.04) | 2 (2-3) | 1 (1-2) | 32,482 (32,470-50,836) | 256 (217-418) | 5 (5-6) | 0 / 0 / 6 / 0 |
| click-callers | plain | 5/5 | 0.03 (0.03-0.03) | 4 | 3 | 63,174 (63,137-63,309) | 531 (516-585) | 8 (8-9) | 0 / 0 / 10 / 0 |
| click-callers | plain+groot | 5/5 | 0.04 (0.03-0.05) | 4 (4-6) | 3 (3-5) | 65,418 (65,351-99,989) | 536 (463-1,001) | 11 (8-16) | 0 / 0 / 13 / 0 |
| click-rename | plain | 5/5 | 0.14 (0.12-0.16) | 11 (9-11) | 10 (8-10) | 281,034 (234,240-302,212) | 2,783 (2,458-3,370) | 29 (23-31) | 0 / 0 / 20 / 0 |
| click-rename | plain+groot | 5/5 | 0.15 (0.09-0.15) | 14 (11-17) | 13 (10-16) | 266,049 (211,419-398,189) | 2,680 (2,011-3,316) | 37 (33-51) | 10 / 0 / 22 / 1 |
| hono-rename | plain | 4/5 | 0.05 (0.05-0.08) | 5 (4-9) | 4 (3-8) | 88,712 (69,936-175,122) | 1,177 (1,024-2,025) | 15 (13-24) | 0 / 0 / 7 / 0 |
| hono-rename | plain+groot | 5/5 | 0.05 (0.05-0.05) | 6 (5-7) | 5 (4-6) | 91,610 (72,606-109,499) | 898 (830-1,009) | 14 (13-14) | 4 / 0 / 13 / 0 |
| click-explain | plain | 5/5 | 0.03 (0.03-0.04) | 4 (3-4) | 3 (2-3) | 64,537 (47,584-64,718) | 438 (273-511) | 7 (5-8) | 0 / 0 / 5 / 0 |
| click-explain | plain+groot | 5/5 | 0.03 (0.03-0.04) | 3 (3-4) | 2 (2-3) | 49,402 (49,366-66,926) | 336 (291-430) | 8 (6-8) | 0 / 0 / 5 / 1 |

Rich baseline (`rich` vs `rich+groot`):

| task | arm | pass | $ | turns | tool calls | input+cache tokens | output tokens | wall s | groot / rg / grep / Read calls |
|---|---|---|---|---|---|---|---|---|---|
| tse-rename | rich | 5/5 | 0.05 (0.05-0.05) | 6 | 5 | 102,644 (102,601-103,225) | 905 (887-1,002) | 15 (14-16) | 0 / 15 / 0 / 0 |
| tse-rename | rich+groot | 5/5 | 0.05 (0.04-0.06) | 5 (4-5) | 4 (3-4) | 93,386 (69,147-96,361) | 890 (680-944) | 12 (9-14) | 0 / 17 / 0 / 0 |
| hono-fix | rich | 5/5 | 0.05 (0.04-0.05) | 6 (5-6) | 5 (4-5) | 90,404 (66,159-92,201) | 748 (662-1,048) | 11 (10-14) | 0 / 1 / 0 / 0 |
| hono-fix | rich+groot | 5/5 | 0.06 (0.05-0.06) | 6 | 5 | 94,476 (86,207-96,331) | 822 (754-876) | 12 (11-13) | 0 / 5 / 0 / 0 |
| hono-callers | rich | 5/5 | 0.04 (0.04-0.05) | 4 (3-6) | 3 (2-5) | 67,292 (49,938-104,960) | 794 (607-1,047) | 10 (7-11) | 0 / 6 / 0 / 0 |
| hono-callers | rich+groot | 5/5 | 0.04 (0.04-0.05) | 3 (3-4) | 2 (2-3) | 51,862 (51,694-70,355) | 851 (584-872) | 9 (8-10) | 0 / 5 / 0 / 0 |
| tse-count | rich | 5/5 | 0.03 (0.02-0.03) | 3 (2-3) | 2 (1-2) | 47,927 (31,735-48,119) | 298 (239-387) | 6 (4-6) | 0 / 8 / 0 / 0 |
| tse-count | rich+groot | 5/5 | 0.03 (0.03-0.04) | 3 (2-3) | 2 (1-2) | 49,858 (32,872-53,831) | 334 (286-499) | 6 (4-7) | 0 / 9 / 0 / 0 |
| click-callers | rich | 5/5 | 0.03 (0.03-0.03) | 3 (3-4) | 2 (2-3) | 48,084 (48,058-64,385) | 439 (415-549) | 7 (6-8) | 0 / 6 / 0 / 0 |
| click-callers | rich+groot | 5/5 | 0.03 (0.03-0.04) | 3 (3-4) | 2 (2-3) | 49,839 (49,756-66,771) | 366 (285-497) | 7 (6-10) | 0 / 6 / 0 / 0 |
| click-rename | rich | 5/5 | 0.10 (0.08-0.14) | 7 (6-11) | 6 (5-10) | 155,330 (132,219-261,901) | 2,059 (1,790-3,491) | 20 (17-32) | 0 / 15 / 0 / 1 |
| click-rename | rich+groot | 5/5 | 0.11 (0.09-0.16) | 10 (8-13) | 9 (7-12) | 207,484 (169,448-269,833) | 2,150 (1,872-2,747) | 29 (25-33) | 9 / 16 / 0 / 0 |
| hono-rename | rich | 4/5 | 0.05 (0.04-0.06) | 5 (3-5) | 4 (2-4) | 89,502 (51,972-96,397) | 1,207 (756-1,314) | 15 (10-16) | 0 / 5 / 0 / 0 |
| hono-rename | rich+groot | 5/5 | 0.05 (0.05-0.06) | 5 (5-7) | 4 (4-6) | 93,796 (73,722-113,231) | 954 (794-1,122) | 13 (13-16) | 5 / 6 / 0 / 0 |
| click-explain | rich | 5/5 | 0.03 (0.03-0.03) | 3 | 2 | 48,583 (48,309-48,725) | 335 (246-385) | 5 (5-6) | 0 / 5 / 0 / 1 |
| click-explain | rich+groot | 5/5 | 0.03 (0.03-0.04) | 3 | 2 | 50,326 (50,218-50,506) | 429 (357-469) | 8 (6-9) | 0 / 5 / 0 / 4 |

Totals per arm (sums over the runs; find/explain = `hono-callers`, `tse-count`, `click-callers`, `click-explain`; refactor/fix = the 3 renames and `hono-fix`):

- `plain`: 37/40 pass, $2.13, 217 turns, 177 tool calls, 4.02M input+cache tokens.
  - find/explain 18/20, $0.69, 78 turns; refactor/fix 19/20, $1.44, 139 turns.
- `plain+groot`: 37/40 pass, $2.16, 230 turns, 190 tool calls, 4.10M tokens.
  - find/explain 17/20, $0.74, 74 turns; refactor/fix 20/20, $1.43, 156 turns.
- `rich`: 39/40 pass, $1.90, 183 turns, 143 tool calls, 3.26M tokens.
  - find/explain 20/20, $0.65, 65 turns; refactor/fix 19/20, $1.26, 118 turns.
- `rich+groot`: 40/40 pass, $2.09, 193 turns, 153 tool calls, 3.43M tokens.
  - find/explain 20/20, $0.73, 62 turns; refactor/fix 20/20, $1.36, 131 turns.
- TS tasks only (hono and tse, 25 runs per arm):
  - `plain` 22/25, $1.12, 126 turns, 2.06M tokens; `plain+groot` 22/25, $1.14, 122 turns, 1.97M tokens.
  - `rich` 24/25, $1.09, 114 turns, 1.91M tokens; `rich+groot` 25/25, $1.18, 112 turns, 1.88M tokens.
- Python tasks only (click, 15 runs per arm):
  - `plain` 15/15, $1.01, 91 turns, 1.97M tokens; `plain+groot` 15/15, $1.02, 108 turns, 2.12M tokens.
  - `rich` 15/15, $0.81, 69 turns, 1.35M tokens; `rich+groot` 15/15, $0.91, 81 turns, 1.55M tokens.

The 7 fails, read by hand. All are real agent mistakes; no check was wrong, so no check changed.

- `hono-callers`, 5 fails (`plain` r1 and r5, `plain+groot` r3, r4 and r5): the answer misses `request`. These agents ran `grep -rn mergePath src | grep -v test` to drop test files. The `request` line (`hono-base.ts:530`) contains `/^https?:\/\//.test(input)`, so `grep -v test` dropped it too. No `plain+groot` run called groot here. The rich arms used `rg -w` and kept the line: 10/10 pass.
- `hono-rename`, 2 fails (`plain` r1, `rich` r1): the agent ran `sed -i '' 's/\bmergePath\b/joinPaths/g'`. BSD `sed` on macOS has no `\b`, so nothing changed (empty diff). The agent saw that `git diff --stat` printed nothing, but still reported success. All 10 non-groot runs made this `sed` mistake; the other 8 saw it and redid the edit with `perl`. 8 of the 10 groot runs renamed with `lsp_rename`, and all 10 passed.

What the transcripts show about groot (all 80 groot-arm runs, read with a script; samples read by hand):

- **groot was used only for renames.** 20 of 80 groot-arm runs called groot: 30 calls, all `lsp_rename`. By task: `hono-rename` 8/10, `click-rename` 10/10, `tse-rename` 2/10, and 0 of the 50 find, explain and fix runs. `ToolSearch` also loaded `lsp_references` in 5 runs and `lsp_workspace_symbol` in 2; neither was called.
- **Each use costs one extra call first.** Claude Code defers MCP tools, so every run that used groot first called `ToolSearch` (`select:mcp__groot__lsp_rename`). This is one extra turn per run.
- **Callers tasks: text search was short, but it needed extra steps for the names.** In `hono-callers` and `click-callers` the agents found the call lines with one `grep`/`rg`, then used 1-3 more `awk`/`sed` calls to find the enclosing function or class of each line. `lsp_references` returns these names in one call (for example `in Context.invoke` for click). In `hono-callers`, the text filter also caused all 5 fails. No agent tried `lsp_references`, also not in the click re-run, where it worked.
- **Renames on TS: `lsp_rename` was right the first time.** On hono it made 28 edits in 3 files and did not touch the second `mergePath` in `src/client/`; on tse it made 49 edits in 19 files. 7 of the 8 hono runs then ran `sed` for the doc-comment examples and the test titles, which a rename does not change (the check does not need them). So groot runs did not use fewer turns: `ToolSearch` (+1) and this follow-up cancel the saved `sed`-then-`perl` retry. Medians: `hono-rename` `plain` 5 vs `plain+groot` 6 turns, `rich` 5 vs `rich+groot` 5.
- **Renames on Python (`click-rename`, re-run): groot worked, but added calls and saved none.** All 10 groot runs called `lsp_rename`:
  - 8 runs started with a dry run. In 2 runs the first call was refused ("rename not started: 8 files use "invoke" in projects that are not loaded yet") and had to be repeated. 8 runs applied the rename; 2 stopped after the dry run or the refusal and edited by hand.
  - The rename made 10 edits in 4 files: 10 of the 15 lines in the reference patch. It cannot reach 4 calls in `tests/test_commands.py`, where `ctx` is an untyped `@click.pass_context` parameter, and 1 example in a docstring. The check needs those test calls, so every run then searched with `grep`/`rg` and edited with `sed`/`perl` (again with some `sed \b` retries), as the other arms do.
  - The dry run's `not searched` list named 8 test files with up to 71 mentions each of the word `invoke` (mostly `runner.invoke`), so it did not point to the missed calls.
  - Count: `ToolSearch` plus 1-2 `lsp_rename` calls are 2-3 extra calls per run. Without them, `rich+groot` runs have 6-10 turns (median 7) and `plain+groot` runs 8-14 (median 11): the same as `rich` (7) and `plain` (11). So the rename tool did not replace any of the text work here; it came on top. Medians: `plain` 11 vs `plain+groot` 14 turns, `rich` 7 vs `rich+groot` 10.
- **groot costs a little even when it is not used.** groot's MCP instructions and the deferred tool names add about 300 tokens to each request, plus about 600 cache-write tokens per run. On the cheapest tasks with no groot call this is about +$0.002-0.003 per run, or +8-11% of $ (for example `tse-count` `plain` $0.025 vs `plain+groot` $0.027 median). This is also why `rich+groot` costs more on the TS tasks with fewer tokens: cache writes cost more than cache reads.
- **Other noise from the shell, in every arm.** In many plain runs, a `grep -rn ... --include=*.ts` or `*.py` (an unquoted glob) failed in zsh with "no matches found" and was repeated. The `sed \b` mistake above happened in all three rename tasks and in all arms.

Answer to the D4 question (does groot help a real agent?), per baseline. Read each line against the ranges in the tables: with 5 repeats per cell, 1 turn or less than about 15% in tokens or $ is within noise.

- **Correctness.** Plain: 37/40 with and without groot. Rich: 40/40 with groot, 39/40 without. The only fails that groot would avoid are the 2 `hono-rename` `sed` fails (one per baseline): 10/10 with groot, 8/10 without. That fits safe renames, but 2 of 10 is a small sample. The 5 `hono-callers` fails are the same `grep -v test` mistake with and without groot, because groot was not used.
- **Find and explain** (`hono-callers`, `tse-count`, `click-callers`, `click-explain`): no change in turns or tool calls (median equal, or 1 apart, in every cell). groot was not called, so it only adds its fixed cost: $ -4% to +13% per task median.
- **Refactor and fix on TS** (`hono-rename`, `tse-rename`, `hono-fix`): turns and tool calls equal within 1 at the median; tokens within -9% to +5%; $ +3% to +21% per task median (the fixed cost again). `hono-fix` never used groot.
- **Refactor on Python** (`click-rename`, with the server working): more turns with groot. Plain: 11 vs 14 turns, tokens -5%, $ +8%. Rich: 7 vs 10 turns, tokens +34%, $ +17%. The cause is above: the rename misses untyped callers, so the text work stays and groot's calls come on top.
- **Time**: mostly within noise. The re-run click cells ran at another time of day, so their wall times are not comparable.
- **In short:** on these 8 tasks, with `sonnet`, groot does not save requests, tool calls, tokens or $. The agent used it only for renames. On TS it removed a real failure mode; on Python it added 2-3 calls, because static rename cannot reach untyped callers. On find tasks the agent did not choose groot, so its main value there (complete answers, enclosing names in one call) was not tested.

Caveats:

- The 30 click cells of the groot arms are a re-run after a harness fix (2026-12-02, see above); the other 130 runs are from the first pass.
- About the first 90 runs of the first pass ran on battery, the rest on power. The order is shuffled within each repeat, but wall times are noisier than the other numbers.
- The tasks are small for groot's target: one `grep` finds all uses of each name. groot targets medium and large repos with many same-name hits (§1 "Target"). Tasks where text search returns many false hits would test that better.
- One model (`sonnet`, effort `medium`), one agent (Claude Code 2.1.334), one machine.

### Rerun with instructions (2026-12-02) (measured on the 10 typed tools)

8 tasks, 5 runs each, arm `plain+groot+instr` (groot plus the CLAUDE.md block), `sonnet`, Claude Code 2.1.334. 40 runs, all valid; $2.94 of $3.30 with the `hono-get-callers` re-run (see notes; the cap was raised for it). Plain baselines are the stored pilot and full runs. Raw data: `bench/results/ab-rerun.json`; report: `bun bench/ab/run.ts --report --campaign rerun`.

Groot use rate (runs with at least one groot call):

| task | runs using groot | groot calls |
|---|---|---|
| hono-rename | 5/5 | lsp_rename 5 |
| hono-callers | 5/5 | lsp_references 8 |
| click-rename | 5/5 | lsp_rename 10 |
| tse-typename-rename | 5/5 | lsp_rename 5 |
| hono-get-callers | 5/5 | lsp_references 5 |
| hono-static-callers | 5/5 | lsp_references 9 |
| mockito-mock-answer | 1/5 | lsp_references 1 |
| click-invoke-callers | 1/5 | lsp_references 1 |

Total: 32/40 runs used groot. Median per task, plain then with groot:

- `click-rename`: $0.14 to 0.09, turns 11 to 9, tokens 281k to 179k. Pass 5/5 both.
- `tse-typename-rename`: $0.06 to 0.04, turns 7 to 4, tokens 103k to 71k. Pass 5/5 both.
- `hono-callers`: tokens 100k to 71k, turns 6 to 5, $0.04 to 0.05. Pass 3/5 to 5/5.
- `hono-rename`: same cost, turns 5 and tokens 89k to 91k. Pass 4/5 to 5/5.
- `hono-static-callers`: worse with groot. Turns 3 to 5, $0.04 to 0.05.
- `mockito-mock-answer`, `click-invoke-callers`: groot was used in 1 run each, so the differences are not groot's effect (mockito tokens 115k to 143k, click-invoke tokens 67k to 54k).
- `hono-get-callers` (re-run after the fix): $0.06 to 0.05, turns 5 to 5, tool calls 4 to 4, tokens 88k to 90k. Pass 5/5 both (0/5 before the fix).

Notes:

- **mockito plain baseline.** The stored json shows 0/5 for plain. That was a wrong check, fixed in #43. The real result is 5/5.
- **`hono-get-callers` 0/5 was a groot bug.** In `src/middleware/timing/timing.ts`, `export const setMetric = (...) => { const metrics = c.get('metric') ... }`. `lsp_references` names the enclosing symbol `metrics` (a local const whose value is a call, not a function) instead of `setMetric`. All 5 runs trusted it ("extra name: metrics") and failed. Fixed in `fix-enclosing-name` (the arrow's parameters were on the next lines). The cell was re-run with the fix (main 4068d81): 5/5 pass.
- **`click-invoke-callers` 1 fail** ("extra name: pass_obj") is an agent mistake: `pass_obj` does not call `invoke`.

Reading, with the rule fixed in advance (D5 item 6): use rate is above 50%, so adoption is no longer the main problem. Savings of 2 turns or 15% are seen on the refactor tasks (`click-rename`, `tse-typename-rename`) and on `hono-callers` tokens, not on the small find tasks. So groot saved on two of the three renames (`hono-rename` was neutral) and on `hono-callers` tokens (not $), and is neutral or slightly worse on the small find tasks. Correctness is better where plain sometimes failed (`hono-callers`, `hono-rename`), and `hono-get-callers` was 0/5 only because of the naming bug (5/5 after the fix, same cost and turns as plain). 5 runs per cell: one sample, one model, one client.

### File move (2026-12-03) (measured on the 10 typed tools)

Task `hono-move-url`: move `src/utils/url.ts` to `src/http/url.ts` in hono and keep it building (16 importing source files in `src/` and `benchmarks/`, plus the `jsr.json` export map). Arms `plain` and `plain+groot+instr`, `sonnet`, Claude Code 2.1.335, campaign `move` (cap $1.50). 8 of 10 planned runs: one plain run hit the 15-minute timeout (the agent waited on its own test command in a `sleep` loop), the harness booked its full $0.50 cap, and the campaign stopped at $1.20 booked ($0.70 really spent). Raw data: `bench/results/ab-move.json`; report: `bun bench/ab/run.ts --report --campaign move`.

- Groot use: 4/4 runs, each with 2 `lsp_move_file` calls. The first call refused (7 files in projects not loaded yet: tests and `benchmarks/`), the second moved the file with 17 edits in 16 files. The agents then edited `jsr.json` by hand (groot does not edit non-source files) and checked with `grep` (3 calls per run).
- Pass: plain 3/4 (the timeout), groot 4/4.
- Median per run, plain then groot (plain without the timed-out run): $0.10 to 0.09, turns 10 to 11, tool calls 9 to 10, input+cache tokens 183k to 198k, output tokens 3.1k to 2.2k, wall time 39 s to 32 s.

After `move-polish` (script on a copy of the pinned hono clone, not an A/B run): the first `lsp_move_file` call now moves `src/utils/url.ts` (17 edits in 16 files, 6.2 s), so a move is 1 call, not 2. The call loads all 19 dependent projects, not 12.

Reading: on this task a plain agent with `grep` and `sed` is as fast and cheap as groot, and groot adds no turn saving (the refused first call costs one turn). The value is safety: groot's edits come from the language server, and the move is all-or-nothing. No efficiency claim for file moves. 4 runs per arm: one sample, one model, one client.

### Import fixes (2026-12-03) (measured on the 10 typed tools)

Task `vue-fix-imports`: in `vuejs/core` (pinned `ce70d74`; path aliases `@vue/*`, a barrel per package, `noUnusedLocals`), the setup moves the prop validation code of `componentProps.ts` to a new `componentPropsValidation.ts` with no import changes; the agent fixes the imports in both files (15 names missing in the new file, 1 in the old one, 5 unused imports). The check needs a clean `tsc`, only import lines changed, imports of the new file only from `@vue/shared`, `@vue/reactivity` or runtime-core itself, and the prop tests. Arms `plain` and `plain+groot+instr`, `sonnet`, Claude Code 2.1.336, campaign `imports` (cap $1.50). 10 runs, $0.85. Raw data: `bench/results/ab-imports.json`; report: `bun bench/ab/run.ts --report --campaign imports`.

- Groot use: 5/5 runs, one `lsp_fix_imports` call each (plus one `ToolSearch`, since the tool is not always loaded). The call added 4 names, removed the 5 unused imports and listed 12 names with several candidates; the agents then wrote the other imports by hand (one `Edit` or `sed` per file).
- Pass: plain 5/5, groot 5/5. Three groot runs first failed on a check bug (the import strip also dropped the comments before the first import, and ts-ls inserts its imports after a leading comment); fixed in the check, the three stored diffs re-checked and passed, and the records say so.
- Median per run, plain then groot: $0.08 to 0.08, turns 7 to 8, tool calls 6 to 7, input+cache tokens 133k to 139k, output tokens 1.8k to 1.8k, wall time 19 s to 21 s.
- One run spent a turn on style: ts-ls's remove-unused edit re-indents the import block (4 spaces), and the agent ran `prettier` to undo it. Fixed after the run: groot now gives ts-ls the indent of each file (its `formattingOptions` request).

Reading: the gain rule (2 turns or 15% fewer tokens or $, at an equal pass rate) is not met. On this task a plain agent copies the imports of the old file, which already holds the right modules, so groot has little to add; the value is that groot never writes a guessed module (the servers' own "add all" picks were wrong here, spike S12). No README claim for `lsp_fix_imports`. 5 runs per arm: one sample, one model, one client.

The tool was removed in v0.7 (D8 item 3): the numbers above are the record; agents also called it 0 times on their own in the D8 `hono-rename` and `hono-move-url` runs.

## Duplicate servers (S5)

*Measured over MCP (0.8.1 and earlier); the script `bench/procs.ts` was removed in 0.9.0: a shell call lives for one command, so no servers stay to survey.*

The survey ran as `bun bench/procs.ts` (it listed each groot process with its client, its working directory and its language servers, and marked a root with 2 or more servers as `DUPLICATE`).

## Install smoke test

`bash bench/smoke-install.sh` packs the tarball and starts it with `npx` and `bunx` on empty caches.

## Rename safety

Rename checks every file again right before writing. If a file changed meanwhile, nothing is written. A failed write is rolled back. BOM, line endings and file mode are kept.

## Known limits (full list)

- TypeScript and JavaScript only (`.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`).
- Windows is not a v0.1 target. Paths are POSIX, and CI runs on Linux.
- The `vtsls` engine can crash on some outside edits of an open file (a vtsls bug in full-text `didChange`). groot restarts it and asks you to retry. The default engine is not affected.
- Rename through a barrel file: a named re-export such as `export { plus as add }` keeps the old public name for users of the barrel. The output names the place, so the agent can rename there next.
- A same-size edit that keeps an old modification time (`cp -p`, `rsync -t`, `touch -r`) is not seen for open files that are not the target of the call. It is seen when the file becomes a target.
- Diagnostics after an edit made outside groot may lag by about 100 ms for files groot never opened. groot waits and checks again when it sees a recent change.
- Rename refuses resource operations (file renames) and edits outside the workspace, under `.git`, or in ignored folders (`node_modules`, `dist`, `build`, `coverage`).
- After an outside edit to a file groot never opened, groot checks the shown result lines against the disk and asks again. Not caught: references on other pages, and a shift that still lands on a whole identifier.
- The text scan that opens dependent projects (before references and rename) stops at 50 000 files and skips files over 1 MB.
- References and rename in a plain JS repo with no `tsconfig.json` or `jsconfig.json` open each file that uses the name, up to 48 per call; when more files use it, references name the rest as not searched and rename is refused. Committed vendored code that uses the same name is not detected; a rename edits it when the server finds it there, and lists the file.
- `vtsls` is not bundled. Install it yourself to use `GROOT_TS_ENGINE=vtsls`.
- A workspace TypeScript 6 without `tsserver.js` makes the server fall back to the bundled TypeScript 6. From v0.6 `tsgo` is the default engine on every workspace (S9 in `docs/history/v0.3-to-v0.6.md` has its numbers); the token benchmark (last run 2026-12-04) runs on tsgo, the other benchmarks were measured with `ts-ls`.
- `ts-ls` with an overloaded function: references without the declaration still list the overload signatures that the server's definition answer does not name (one of three is left out). tsgo leaves out all of them.
- `tsgo` searches symbols by name only in the projects it has loaded. Before a name search, groot opens the first file that holds the name in each project with no open file (at most 16 per call; more make the answer cut). On typescript-eslint this took `groot symbols getParserServices` from 0.8 s to 2.7 s.
- `tsgo`: tsgo sees disk edits through its own file watcher, about 150 ms late. Before each `lsp_diagnostics` pull groot scans the root (up to 5000 source and `.json` files, no `node_modules` or dot dirs) and sends the edits to tsgo. Over 5000 files it pulls again after 250 ms instead, and a later watcher can still give the old answer.
