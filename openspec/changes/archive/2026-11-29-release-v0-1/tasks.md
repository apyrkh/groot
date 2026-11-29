## 1. Packaging

- [x] 1.1 `package.json`: version 0.1.0, keywords, repository, homepage, bugs; check `npm pack --dry-run` contents
- [x] 1.2 Clean-install smoke script (`bench/smoke-install.sh`): tarball into a fresh dir with empty HOME and cache; npx and bunx start and answer tools/list; Node 22 if present

## 2. Benchmarks

- [x] 2.1 `bench/latency.ts`: warm p50/p95 per tool; run and record numbers
- [x] 2.2 `bench/tokens.ts`: 10 tasks, tokenizer, scripted baseline; commit `bench/results/tokens.json`

## 3. Docs

- [x] 3.1 README: install, env vars, tools with examples, benchmark table and caveats, known limits
- [x] 3.2 `docs/project-context.md`: A6 results and benchmark numbers

## 4. Wrap-up

- [x] 4.1 `bun run check` passes; A6 checklist in design.md with evidence
