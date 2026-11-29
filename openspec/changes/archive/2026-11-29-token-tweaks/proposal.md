## Why

The v0.1 benchmark showed where groot wastes tokens: references with snippets on long lists, and diagnostics with one `— clean` line per file. The tool schema is also paid once per session, and v0.2 adds four tools. This item is C8 item 1 (C2, C4, C7): fix these before the new tools build on the same formatters.

## What Changes

- **BREAKING (output shape)** `lsp_references`: `snippets` has no default. When it is not given, it is auto: on when the whole result has 10 refs or fewer, off above (total count, so every page of a long result is compact). With snippets off, the output uses a compact form, one line per file: `src/cli.ts  12:9 48:3`. When auto turned snippets off, the last line has the hint `snippets=true for source lines`, joined with the paging hint: `+3 more → offset=20 · snippets=true for source lines`.
- **BREAKING (output shape)** `lsp_diagnostics`:
  - Files with something to report come first. Clean files go into one last line: `clean: a.ts, b.ts` for up to 5 files, `clean: 14 files` above 5.
  - Per file, errors come first and in full (the 50-per-file cap stays). At most 10 warnings are listed; the rest become one line `+N more warnings`, with no "how to get more" hint (the one exception to the A2 rule).
  - `severity` keeps its v0.1 meaning. No new arguments.
- Shorter tool and argument descriptions. A test checks that all tool schemas together stay at or under 1,800 tokens (o200k proxy).
- The token benchmark reports the schema size against the budget. It is re-run, and `bench/results`, `docs/BENCHMARKS.md` and the README numbers are updated.
- Golden tests are updated to the new shapes. The v0.1 shapes are not kept (C2).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `read-tools`: the `lsp_references` output requirement (auto snippets, compact form, hint line).
- `diagnostics`: the output format (order, one clean line) and truncation (warning cap with a count line).
- `mcp-server`: a new requirement for the tool schema budget.
- `release`: the benchmark also reports the schema size against the budget.

## Impact

- Code: `src/tools/references.ts`, `src/tools/format/references.ts`, `src/tools/diagnostics.ts`, `src/tools/format/diagnostics.ts`, descriptions in all `src/tools/*.ts` and `src/core/args.ts` (`positionArgs`), `src/mcp/server.ts` (a shared tool-list builder for the budget test).
- Tests: golden files under `test/tools/golden/`, `test/tools/format.test.ts`, `test/tools/diagnostics.test.ts`, `test/tools/read-tools.test.ts`, `test/e2e.test.ts` (no `snippets` default), a new schema budget test.
- Bench and docs: `bench/tokens.ts`, `bench/results/tokens.json`, `docs/BENCHMARKS.md`, `README.md`.
- No new dependencies (`gpt-tokenizer` is already a dev dependency). No change to locked decisions.
- Agents that parse the v0.1 shapes break. This is fine before 1.0 (C2).
