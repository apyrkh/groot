## 1. Remove the tool

- [ ] 1.1 Delete the tool, formatter, registration, tests and goldens; verify `rg lsp_fix_imports src test` is empty
- [ ] 1.2 Remove provider fields, engine hooks, handle methods, format helpers, ts-ls `formattingOptions` answer and code action caps that nothing else uses; verify each with a usage search and `bun check`
- [ ] 1.3 Guide, instructions block, skills, README, CLAUDE.md; regenerate generated text; update tool count (10) in `bench/smoke-client.mjs` and tests; verify guide <= 270 and block <= 150 tokens

## 2. Docs and record

- [ ] 2.1 `docs/project-context.md` D8 item 3 and D7 item 5, `docs/BENCHMARKS.md` closing line, bench harness comment; spikes still type-check

## 3. Verify

- [ ] 3.1 `bun run verify` green, `npm pack --dry-run` lists 6 files, built CLI shows 10 tools and `lsp_diagnostics` works on a TS 6 fixture
