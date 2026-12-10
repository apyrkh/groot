## Why

The usage scan of 2026-12-10 (the first real data: one real usage project, 436 transcripts, 860 groot shell commands, 3 MCP calls) gave the owner a new build order, D11. Two things must come first, before any code of D11 changes the numbers:

- **Keep the evidence.** The scan logic lives in scratch scripts that are temporary. `bench/usage-scan.ts` must hold it, so the rescan at the end of D11 runs the same counts on the same rules.
- **Write the plan down.** `docs/project-context.md` still names D10 as current and D10 item 8 as open. D11 is agreed (2026-12-10), and D11 changes locked decisions that name MCP.

This change is items 1 and 2 of the D11 plan. It changes no product code.

## What Changes

- **Bench only: `bench/usage-scan.ts` counts more** (counts only, as before: no transcript content, prompts or file paths in the output):
  - per groot command: calls, calls piped into `head`, `tail` or `rg`/`grep`, and calls with `2>/dev/null`;
  - groot share of TS/JS navigation: read-like (`def`, `outline`, `at` against the Read tool and `cat`, `sed -n`, `head`, `tail` on TS/JS files), search-like (`grep`, `refs`, `symbols` against `rg`/`grep`), check-like (`groot check` against `tsc` and typecheck scripts), in total and per day;
  - "several matches" lists found in the output text, and what the next 1-3 tool calls of the same agent do: ran a suggested command, read or searched by hand, or nothing related;
  - same-file read (Read, `cat`, `sed -n`) within the next 1-3 tool calls after a groot call, per command;
  - duration of groot-only Bash calls (tool_use to tool_result), median and p90, labelled as an estimate;
  - `--project groot` and `--project groot-mcp` match a folder name that ends with `-groot-mcp` (the old repo key) or `-groot` (the future one), and no other folder, such as `…-groot-foo`.
- **Docs only: `docs/project-context.md`.**
  - The top: current build order D11, new Status line.
  - A new `## D11` section after D10, in the form of D10: the four changes (`d11-baseline`, `shell-only`, `trust-fixes`, `fit-habits`) and the rescan.
  - D10 item 8 `dogfood-rescan` closed as done by the scan of 2026-12-10, with its counts.
  - The locked rows of §1 that name MCP (Positioning, `rename`, Output, Scope from D9, Logging), §0 and A3: planned edits in the form of `mcp-sync` ("changed by `shell-only`, 2026-12-10; before: …").
  - The owner's two decisions of 2026-12-10 are recorded: remove the MCP server and rename the package to `@apyrkh/groot`; and "declaration first" (this narrows "groot never picks").
  - Part B: marked where D11 replaces it.

Not in this change: any edit of `src/`, tests of the product, `README.md`, `CLAUDE.md` or the specs of the MCP server; the removal of MCP, the rename and the trust fixes (the next changes of D11); a run of the new scan on real data (the numbers in the docs come from the scratch scripts of 2026-12-10); copying any scan data into the repo.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `benchmark`: a requirement for the usage scan (the counts above, counts-only output, project filter for both folder keys).

## Impact

- Code: `bench/usage-scan.ts` only; tests in `test/bench/usage-scan.test.ts`. `spikes/s17-read-classify.ts` imports from the scan; its tests must keep passing.
- Docs: `docs/project-context.md` only (a docs-only part: CI skips docs-only changes, but this change also touches `bench/`).
- Locked decisions: none change now. The edits to §1 are written as "changed by `shell-only`" and are planned text; the rows are not rewritten as done until `shell-only` ships. The owner's decisions of 2026-12-10 (see design.md) are the go for them.

## What speaks against the design

- The scan is heuristic: shell text is split by a small parser, "same file" is a path match, and "several matches" is found in output text. A change of the output wording of groot would blind the list detector. The test fixture holds the exact text of today's list, so a wording change fails a test.
- The follow-up counts look at the next 1-3 calls of one thread only. An agent that reads the file ten calls later is not counted.
- Duration from the transcript timestamps includes model-side delay between the tool call and its result being written; it is an upper estimate, not a measurement.
- The counts of the scan of 2026-12-10 come from scratch Python, and the TS script may differ by a few units. The docs say which counts are from the scratch scan; the rescan compares with the TS script, so the baseline is rerun once with it (task 1.9) and any difference is noted in the docs.
