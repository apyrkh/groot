## Why

The benchmark counts only tokens. The next v0.3 items are about round trips (`one-call-answers`) and a real A/B test (`ab-test`), so they need the number of requests per task, on the groot side and on the `rg`/`fd`/Read side. The benchmark also never checks that an answer is complete. In v0.2.1 we saw that an unknown test layout can make references miss files with no warning, and the benchmark would not notice. D3 item 1 (`bench-v2`) asks for both, before any round-trip work.

## What Changes

- Each task records two numbers per side next to tokens:
  - **requests**: the tool calls the flow makes (every page, every repeat call, every `rg`, Read and Edit).
  - **turns**: the rounds the flow needs, when calls that do not depend on each other go out together.
- Each side of a task is a named **flow** (`groot`, `baseline`). Later items can add more flows to the same task (for example `groot+body` in `one-call-answers`) and compare them.
- The groot flow follows what groot tells the agent to do: it pages to the end, and when the answer ends with `not searched:` lines it repeats the call or runs the text search the note asks for. All of these calls count.
- A **completeness check** runs on every task whose answer is a set of places (references and rename):
  - The oracle is `rg -w <name>` over the whole workspace (not only `src`), with the repo's file globs.
  - Files that `rg` finds and groot does not are checked against a committed, reviewed notes file. Each entry says why the file is not a miss (a comment, a string, another symbol with the same name) or marks it as a known miss.
  - A file that is neither found, named as `not searched`, nor in the notes is an **unexplained miss**. The run lists it and exits with an error. A note that no longer matches (stale) is an error too.
  - The baseline flow is checked against the same oracle, so its noise (false hits) and its misses are reported too.
- New tasks that target the "unknown test layout" class of miss: a generated copy of the monorepo fixture with tests in several layouts (unlinked test tsconfig, `__tests__` with no test config, a root `e2e/` project, a plain `.mjs` script).
- New optional tasks on `typescript-eslint` (pinned, already used by S1 and S4), a large monorepo, for references with a barrel re-export.
- The per-task token numbers of tasks 1-26 and the C7 summary slices stay the same. New tasks go into a new summary only.
- `docs/BENCHMARKS.md` gets the request and turn columns and a completeness section. The README stays as it is.

## Capabilities

### New Capabilities

- `benchmark`: what the benchmark measures per task beyond tokens: flows, requests, turns, and the completeness check against `rg -w`.

### Modified Capabilities

None. The `release` capability keeps its "Release evidence" requirement (token table, schema budget, results JSON); the new capability adds to it and does not change it.

## Impact

- Code: `bench/tokens.ts` (flows, request and turn counts, new tasks, new summary keys), a new pure module `bench/completeness.ts`, and a new committed notes file `bench/completeness-notes.json`. Unit tests for the pure parts in `test/bench/`.
- Results: `bench/results/tokens.json` gets new fields. Existing fields keep their values.
- Docs: `docs/BENCHMARKS.md`.
- No change to `src/`, the tool schemas, the tool output, or the published package. stdout rules do not apply (the bench is not the server), but the bench still reads only the server's stdout through the MCP client.
- Run time grows with the `typescript-eslint` tasks; they are skipped when the clone is missing, like hono and click.
