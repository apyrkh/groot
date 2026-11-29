## Why

Build-order item 8: prove the A6 exit criteria and make the package ready to publish. Done when A6 holds. Publishing to npm stays the user's step.

## What Changes

- Evidence for each A6 criterion: tests on both fixtures, a clean-install smoke test of the packed tarball (npm and bun, Node 22 when present), and a warm latency script.
- `bench/latency.ts`: warm p50 per tool through the built CLI. Not shipped.
- `bench/tokens.ts`: 10 fixed tasks, groot output vs a scripted `grep + read` baseline, counted with a local tokenizer. Raw results committed as JSON.
- README: install lines, env vars, tools with output examples, benchmark table, known limits.
- `package.json`: version 0.1.0, metadata (keywords, repository, homepage, bugs). License only if one is already named.
- `docs/project-context.md`: A6 results and benchmark numbers.

## Impact

- No change to tool behavior or `src/`.
- `bench/` is outside `files`, so the tarball does not change except `package.json` and README.
