## Why

To learn about a symbol, an agent calls `lsp_definition`, `lsp_hover` and `lsp_references`, and reads three answers that overlap. C8 item 8 asks for one compact `symbol_brief` call (C5 shape): where it is defined, its signature, the first doc line, how many refs, and the callers. Done when golden tests pass and its benchmark task beats definition + hover + references.

## What Changes

- New tool `symbol_brief {file, line, symbol?, column?, occurrence?}` (the common position input), plain text (C5 shape):
  - line 1: `<symbol> — <kind>, <path>:<line>:<col>` (the declaration; `(+N more definitions)` for overloads);
  - the signature (hover, collapsed to one line) and the first doc line, each on its own indented line;
  - last line: `N refs in M files · callers: <path>:<line> <name>, … (+K)` (top 5, sorted by path and position).
- Callers come from call hierarchy (`incomingCalls`). A server without `callHierarchyProvider`, or a symbol that is not callable (type, interface, variable), falls back to the first 5 reference sites: `uses: <path>:<line>, …`.
- References are counted like `lsp_references`: dependent projects are opened first, the declaration is dropped, the count is asked again while it changes. That code moves into one shared helper used by both tools.
- Hover and kind are taken at the declaration, not at the call site (an import would give `(alias)`). Kind comes from `documentSymbol` of the declaring file with the same labels as `outline`.
- Both TS engines are covered (ts-ls and tsgo). The client now declares call hierarchy support; `ServerCaps` gets `callHierarchy`.
- Guide line, `SKILL.md`, README row. Tool schemas stay within 1,800 tokens.
- Benchmark: new hono task(s) `symbol_brief` vs `lsp_definition` + `lsp_hover` + `lsp_references`.

## Capabilities

### New Capabilities

- `symbol-brief`: the `symbol_brief` tool, its input, output shape, callers and fallbacks.

### Modified Capabilities

- `mcp-server`: the tool list has eight tools.
- `agent-guide`: the guide names `symbol_brief`.

## Impact

- Code: `src/tools/symbol-brief.ts`, `src/tools/format/brief.ts`, `src/tools/ref-search.ts` (new); `src/tools/references.ts`, `src/tools/outline.ts` (small exports), `src/tools/index.ts`, `src/lsp/caps.ts`, `src/lsp/server-handle.ts`, `src/providers/types.ts` and `src/providers/ts` (the `callHierarchyPerProject` engine flag and the optional `importLine` hook), `src/guide.ts`, `skills/groot/SKILL.md` (generated).
- Tests: formatter goldens, goldens on both fixtures (ts-ls) and on the TS 7 fixture (tsgo), fake-server tests (callers, no call hierarchy), e2e tool list, schema budget.
- Bench: `bench/tokens.ts`, `bench/smoke-client.mjs` (tool count), `bench/results/tokens.json`, `docs/BENCHMARKS.md`, `README.md`.
- No new dependencies, no change to a locked decision.
