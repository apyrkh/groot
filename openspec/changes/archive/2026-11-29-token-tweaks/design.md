## Context

See proposal.md for why. Current state:

- `lsp_references`: `snippets` has `default: true` in its `ArgSpec`. `validateArgs` fills defaults, so the tool always sees a boolean. An arg with no `default` stays `undefined`, and `toJsonSchema` then writes no `default` key. So "no default" needs no change in `src/core/args.ts`.
- `formatReferences` prints a path line, then one line per ref. With snippets off it prints only the position, still one line per ref (`fmt-refs-nosnip`).
- `formatDiagnostics` prints one section per file in the given order, `<path> — clean` for clean files, and one cap line at 50 per file.
- Tool schema (`tools/list`): 948 tokens. JSON structure is most of it. `positionArgs` is repeated in 4 tools, so its descriptions count 4 times.
- v0.1 benchmark: task 4 (small diagnostics) 63 vs 34 (0.54x); task 8 (hono `HTTPException`, 69 refs) 1547 vs 2052; task 9 (hono `mergePath`) 665 vs 1161.

## Goals / Non-Goals

**Goals:**

- The C4 shapes for references and diagnostics, locked by golden tests.
- Shorter descriptions, and a test that keeps all schemas at or under 1,800 tokens.
- Benchmark re-run with schema size and budget reported.

**Non-Goals:**

- No new arguments, no new tools, no git logic, no change to `severity`.
- No change to the A2 header shapes (`<symbol>: N refs in M files`, `<path> — <counts>`).
- No change to how the baseline counts calls. One new benchmark task is added (noisier small-fixture diagnostics).

## Decisions

### References: auto snippets

- The tool decides, the formatter only prints. In `references.ts`: `auto = args.snippets === undefined`; `on = auto ? total <= 10 : args.snippets` (`total` = all refs, not the page). The formatter gets `snippets: boolean` and `snippetsHint: boolean` (true only when auto turned them off). The threshold is a named constant `AUTO_SNIPPETS_MAX = 10`.
- The tool still reads page files for the stale check (`staleFiles`). It sets `lineText` only when snippets are on.
- Compact form: `<path>  <pos> <pos> …`, two spaces after the path, one space between positions, in position order. No line wrap: `limit` (max 200) bounds the line.
- Last lines: the paging line, with ` · snippets=true for source lines` added when the hint is on. With no paging line, the hint is its own line. Resolution and warming notes come after, as today.
- Why in the tool and not the formatter: the formatter stays a pure "print what you are told" function, and the golden tests can lock each mode directly.

### Diagnostics: order and caps

- `formatDiagnostics` splits sections into two groups:
  - "report" sections, in the given order: files with diagnostics after the severity filter, failed files (`<path> — <reason>`), and clean files that have a stale note;
  - plain clean files.
- After the report sections: one clean line. `clean: a, b` for 1 to 5 files, `clean: N files` above 5. Then the trailing notes (warming).
- Per file, after the severity filter and the sort (severity, then position):
  1. errors, up to 50;
  2. warnings, up to 10, while the file total is under 50;
  3. info and hints (`all` only), while the file total is under 50.
- Count lines at the end of the section, in this order:
  1. `+N more warning(s)`: every warning not listed. No hint (the A2 exception, C4).
  2. `+N more (cap 50 per file; <hint>)`: every non-warning item not listed. Same hint text as v0.1.
- The header counts all items of the chosen severity, as today.

### Descriptions and the schema budget

- New texts, measured as a draft at 844 tokens for the five tools (from 948). Goal: at most 850 now, which leaves about 950 for the four v0.2 tools and `kind`.
  - Tools: `lsp_definition` "Where a symbol is defined, with its signature line."; `lsp_hover` "Type and short docs of a symbol."; `lsp_references` "All uses of a symbol, grouped by file, paged."; `lsp_diagnostics` "Errors and warnings of files, as they are on disk now."; `lsp_rename` "Rename a symbol in the whole workspace and write it to disk. dryRun=true only lists the edits."
  - Common args: `file` "Path, absolute or relative to the workspace root"; `line` "1-based line"; `symbol` "Identifier on that line (±3 lines searched). Needed unless column is set"; `column` "1-based column; wins over symbol"; `occurrence` "Which match on the line (default 1)".
  - Other args: `limit` "Max refs per page"; `offset` "Refs to skip (paging)"; `snippets` "Source line per ref. Omit for auto: on for 10 refs or fewer in total"; `files` "Paths, absolute or relative to the workspace root"; `severity` "error: errors only. warning: errors and warnings. all: also info and hints"; `newName` "New name"; `dryRun` "Preview only, write nothing".
  - The implementer may tune the words; the budget test is the limit.
- One builder for the list: move the `tools/list` mapping in `src/mcp/server.ts` into an exported pure function `toolList(tools)`. The server and the budget test both use it, so the test counts exactly what clients get.
- Budget test: `test/mcp/schema-budget.test.ts` counts `JSON.stringify(toolList(allTools))` with `gpt-tokenizer` (o200k_base) and fails above 1,800.

### Benchmark

- `bench/tokens.ts`: add `schemaBudget: 1800` next to `schemaTokens` in the JSON, print `tool schema: N / 1800 tokens`, and exit with code 1 when over.
- The pager `refsAll` keeps working: the header did not change.
- Add a new task: small-fixture diagnostics, noisier (many old warnings or hints, more than 5 clean files). The baseline counting is unchanged. Re-run, then update `bench/results/tokens.json`, the table and totals in `docs/BENCHMARKS.md`, the "1.8x" line and the snippets tip in `README.md`, and the numbers in A6/C1 only if the user asks (project-context is the user's file for decisions; this item records results in BENCHMARKS.md).
- Expected numbers (estimated from the v0.1 raw output): task 8 about 760 (from 1547), task 9 about 170 (from 665), task 3 unchanged (6 refs, snippets stay on), task 4 about 61 (from 63; user decision A: no worse than 0.54x, and BENCHMARKS.md explains why 1.0x is impossible there: the one-line `tsc` output and the groot call cost). The new noisy task must reach at least 1.0x.

### Golden tests

- Formatter goldens (`test/tools/format.test.ts`): refs compact with auto hint and paging (`fmt-refs-auto-page`), auto hint alone (`fmt-refs-auto-all`), explicit false (`fmt-refs-nosnip`, new shape), snippets on (existing). Diagnostics: noisy first with failed and clean files (`fmt-diag-default`, new shape), more than 5 clean files (`fmt-diag-clean-many`), more than 10 warnings (`fmt-diag-warnings`), `all` with the warning cap, 52 errors (`fmt-diag-truncated`, kept).
- Real-engine goldens (`test/tools/diagnostics.test.ts`): `diag-single-several` gets the new order; a new `diag-single-clean-many` writes 6 extra clean files into the fixture copy and asks for 8 files. Clean-only goldens (`diag-single-clean`, `diag-mono-clean`, `*-after-fix`) become `clean: <path>`.
- `test/e2e.test.ts`: `snippets` has no `default` in the schema.

## Decisions without the user

- **Schema for "auto":** `snippets` has no `default` key; its description says "Omit for auto: on for 10 refs or fewer in total". No new `ArgSpec` field.
- **Auto uses the total count** (user decision, overrides the per-page wording). A large result stays compact on every page, including a short last page. Total 10 or fewer: snippets on. More: off, with the hint.
- **Hint only for auto.** An explicit `snippets: false` gets no hint; the agent already chose.
- **Hint with no next page** is its own last line before the notes.
- **Failed files** (`— file not found`) stay in the "report" group, in the given order. They are not clean, and the agent must see them.
- **Stale clean file** keeps its own `<path> — clean` section with the note. A "clean" that may be wrong must not hide in the clean line.
- **One clean file** prints `clean: <path>` (no special case).
- **Two count lines.** `+N more warnings` counts all unlisted warnings; the old cap line counts only unlisted non-warnings. Singular for one: `+1 more warning`.
- **Info and hints** under `severity: all` have no own cap; the 50 total cap covers them.
- **Warnings golden on the formatter only.** The TS fixtures give hints, not warnings, for unused names, so a real-engine golden with more than 10 warnings is not needed. The clean-files golden runs on the real engine.
- **Budget check** is a unit test (fails `bun run check`), and the bench also reports it and exits 1 when over. Goal for this item: at most 850 tokens for the five tools.
- **Builder move:** `toolList()` is exported from `src/mcp/server.ts` (MCP shape, so it stays in the front-end, not in the core).
- **project-context.md** was updated by the user's request for the two decisions (total-count auto, Option A target). Results go to BENCHMARKS.md and README.

## Risks / Trade-offs

- [Task 4 can not reach 1.0x with these shapes] → user chose Option A: keep it no worse than v0.1, explain, and add a noisier task that must reach 1.0x.
- [Agents lose source lines on long lists] → the hint line says how to get them; `snippets: true` gives the v0.1 lines.
- [Large result is compact on every page] → by design; the hint says how to get source lines.
- [The compact refs give less text than the `rg` baseline, so the ratio flatters groot] → say so in the BENCHMARKS.md caveats.
- [A description that is too short confuses agents] → keep "what it returns" and "what to pass"; the routing guide (`agent-guide` item) adds the rest.

## Evidence (done-when check)

- Goldens lock: more than 5 clean files (`fmt-diag-clean-many`, `diag-single-clean-many`), more than 10 warnings (`fmt-diag-warnings`, `fmt-diag-warnings-all`), compact refs (`fmt-refs-auto-*`, `fmt-refs-nosnip`). A tool test checks that auto uses the total count.
- Benchmark (same twice): task 8 1547 -> 637 tokens; task 9 665 -> 166; task 4 63 -> 61 (0.54x -> 0.56x, no worse than v0.1); new task 11 (21 old errors, 9 clean files of 13) 613 vs 634 = 1.03x. Total 2170 vs 5943 (2.7x). Schema 846 / 1800 tokens.
- Task 11 was sized to show the break-even, not as a typical case. Estimated from the recorded output: about 0.75x at 6 old errors, break-even at about 18. The win comes from shorter error lines, not from the `clean:` line (`tsc` prints nothing for clean files). It has no warnings, so it does not test the warning cap; the formatter goldens lock that.
- Tasks 8 and 9 are not like for like: the compact form returns positions, `rg` returns lines. With the v0.1 snippets form for these two tasks, the total would be 3579 vs 5943 (1.66x). BENCHMARKS.md and the README say so.
- Deviation: the noisy task uses old errors, not warnings or hints. `tsc` prints no hints, so a hint-only file would give groot nothing to show and the baseline nothing to compare.
