## Why

To learn what a large file holds, an agent reads the whole file. Token cost grows with file size. C8 item 6 asks for an `outline` tool (C5 shape): a compact `documentSymbol` tree with line numbers, so the agent can skip the Read, or read only the window it needs. Done when golden tests pass on both fixtures and its benchmark task beats a Read of the whole file.

## What Changes

- New tool `outline {file, depth? = 2}`, plain text (C5 shape):
  - header `<file> — N symbols`, then one line per symbol: `<indent><line>  <label> <name>`, in source order;
  - `depth` 1 = top level only, default 2 (top level and their members), at most 6;
  - symbols cut by `depth` give one line `+N nested → depth=<depth+1>`; more than 300 lines give `+N more symbols`.
- Locals inside functions, methods and constructors are not listed (they are not the shape of a file).
- Labels come from the LSP symbol kind. The provider may refine them through an optional `outlineLabel` hook: the TS provider labels type aliases (`type`), function-valued constants (`function`), and `const`/`let`, and leaves out import bindings. The tool and core code stay language-free.
- The LSP client now says it supports hierarchical document symbols. ts-ls otherwise returns a flat, name-sorted list.
- A flat `SymbolInformation` answer is accepted (all symbols at top level, `container.name`).
- A server without `documentSymbol` gives a one-line error.
- The routing guide (instructions, prompt, resource, `SKILL.md`) gets one line for `outline`.
- Benchmark: two new tasks on hono (12, 13): `outline` vs a Read of the whole file. `docs/BENCHMARKS.md`, `bench/results/tokens.json` and the README are updated.

## Capabilities

### New Capabilities

- `outline`: the `outline` tool, its input, output shape, depth, caps and errors.

### Modified Capabilities

- `mcp-server`: the tool list has seven tools (adds `outline`).
- `agent-guide`: the guide names `outline`.
- `ts-provider`: outline labels for TS declarations.

## Impact

- Code: `src/tools/outline.ts`, `src/tools/format/outline.ts`, `src/providers/ts/outline.ts` (new); `src/tools/index.ts`, `src/providers/types.ts` (optional `outlineLabel`), `src/providers/ts/index.ts`, `src/lsp/caps.ts` (`documentSymbol`), `src/lsp/server-handle.ts` (client capability), `src/guide.ts`, `skills/groot/SKILL.md` (generated).
- Tests: formatter goldens, goldens on both fixtures (ts-ls) and on the TS 7 fixture (tsgo), a fake-server test (tree, flat answer, no capability), label unit tests, e2e tool list, schema budget (about 980 tokens after).
- Bench: `bench/tokens.ts`, `bench/results/tokens.json`, `docs/BENCHMARKS.md`, `README.md`.
- No new dependencies, no new env vars, no change to a locked decision.
