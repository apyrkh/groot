## Why

An agent that knows a name but no file has to `rg` for the declaration and guess its keyword. C8 item 9 asks for `lsp_workspace_symbol` (C5 shape), with a project warm-up: tsserver searches only loaded projects (S2), so a symbol in a package with no open file is not found. Done when it finds a symbol in a monorepo package that has no open files.

## What Changes

- New tool `lsp_workspace_symbol {query, limit? = 20}`, plain text (C5 shape): one line per match, `<name>  <label>  <path>:<line>`, in the server's order. `limit` is at most 100. A cut gives `+N more → limit=<n> or a longer query`.
- The tool takes no file. A new context call `ctx.workspaces()` finds the languages that have source files under the root (one scan per provider), starts or reuses that server, warms it up and waits for readiness.
- Warm-up is an engine flag, `EngineSetup.workspaceSymbolPerProject` (ts-ls and vtsls): the server searches loaded projects only, so one file per project that has no open document is opened, up to 16 per call. Project discovery is the existing one (`projectMarkers`, `projectKey`), through the walk now shared with `openDependents` (`scanTree`). When the cap leaves projects out, the answer says `(searched N of M projects; repeat the call to load more)`; opened files stay open, so a repeat call goes on with the rest. tsgo needs one open file only: it searches the whole workspace (measured), so it is not flagged.
- ts-ls passes its most recently used file to `navto`, so its own `workspace/symbol` searches only that file's projects, not every loaded one (measured). A new optional engine hook `EngineSetup.workspaceSymbols` lets ts-ls ask tsserver for all loaded projects through `typescript.tsserverRequest` (`navto` without a file). A failure falls back to the standard request.
- Labels come from the LSP kind, refined by the provider's `outlineLabel` on the declaration line (type alias, function-valued const; import bindings are left out). Matches in ignored directories (`node_modules`, `dist`, ...) are dropped.
- A server without `workspaceSymbol` gives a one-line error. No source files gives a one-line error.
- The guide (instructions, prompt, resource, `SKILL.md`) gets one line; the README gets a row.
- Benchmark: tasks 16-17 on hono, `lsp_workspace_symbol` vs one declaration `rg`. Recorded as a tie or a loss on tokens, with the reason.

## Capabilities

### New Capabilities

- `workspace-symbol`: the tool, its input, output shape, caps and errors.

### Modified Capabilities

- `mcp-server`: the tool list has nine tools.
- `agent-guide`: the guide names `lsp_workspace_symbol`.
- `ts-provider`: engine flag and tsserver `navto` search for ts-ls and vtsls.
- `tool-core`: `ctx.workspaces()`.

## Impact

- Code: `src/tools/workspace-symbol.ts`, `src/tools/format/workspace-symbol.ts`, `src/core/workspace.ts`, `src/providers/ts/navto.ts` (new); `src/core/dependents.ts` (`scanTree` extracted), `src/core/tool-core.ts`, `src/tools/index.ts`, `src/tools/outline.ts` (kind names exported), `src/providers/types.ts` (`auxiliaryFile`, added at review), `src/providers/ts/index.ts`, `src/providers/ts/engines.ts`, `src/lsp/caps.ts`, `src/lsp/server-handle.ts`, `src/guide.ts`, `skills/groot/SKILL.md` (generated).
- Tests: formatter goldens, goldens on both fixtures with ts-ls and on the TS 7 fixtures with tsgo, fake-server tests (no capability, cap hit, repeat call), e2e tool list, schema budget (1236 tokens after).
- Fixtures: new files only (`monorepo/packages/core/src/lookup.ts`, `single/src/catalog.ts`).
- Bench: `bench/tokens.ts`, `bench/results/tokens.json`, `docs/BENCHMARKS.md`, `bench/smoke-client.mjs`, `README.md`.
- No new dependencies, no new env vars, no change to a locked decision.
