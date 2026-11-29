## Context

All v0.2 items are merged. This item adds proof, schema trimming and docs.

## Decisions

- Schema trimming changes descriptions only; meaning agents need is kept.
- Benchmark tasks and baselines are not changed to win a ratio.
- Items needing the user (npm publish, real-world smoke test, S5 week of data, exceptions to C7) are recorded as pending, not invented.

## Decisions without the user

- **Token ratio measure.** C7 is ambiguous ("overall", "like for like"). I report four numbers (`summary` in `bench/results/tokens.json`): tasks 1-11 and all 26 tasks, each in the current form and with the v0.1 snippets form for the reference tasks, all with the schema paid once. I trimmed the schemas until tasks 1-11 reached 1.8x (1.81x after review). I read "overall" as all 26 tasks: met (6.0x, 4.1x like for like). The narrow tasks 1-11 slice like for like is 1.27x with schema (1.66x without); it is pending the user, not recorded as met.
- **Schema trim.** Descriptions only: position arguments (shared text, 5 tools), paging, severity, snippets, tool summaries. Types, enums, defaults and limits are unchanged. Margin to 1.8x is small: 3286 tokens vs a 3301 limit (15 tokens). The review restored `workspace-relative` for `file`, `±3 lines` for `symbol` and `open files` for `groot_status`, with fewer tokens than the builder's text.
- **`bench/tokens.ts`** now also runs the references tasks with `snippets: true` to compute the like-for-like totals, counting the extra output only (the v0.1 call had no `snippets` argument). Tasks and baselines are unchanged.
- **No CHANGELOG file** exists, so none is added; the C7 results section holds the release notes.
- **`node_modules/.bin` for Python and the marker-less Python repo** are recorded as pending the user in C7 results; code is not changed.
- **README** Python text already matched the code (including `node_modules/.bin`), so only the benchmark section, intro and numbers changed.
