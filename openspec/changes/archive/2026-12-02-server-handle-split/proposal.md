## Why

`src/lsp/server-handle.ts` is 914 lines. One class mixes three jobs: the process supervisor (spawn, engine fallback, crash and restart, shutdown), the diagnostics read (pull, engine pull, settle, push fallback) and the readiness glue (tracker choice, readiness pulls, `$/progress`, the wait). The next two D3 items touch all three: `java-provider` (item 4) adds a bounded first-call wait, a `ServiceReady` readiness and an "importing" state, and `server-budget` (item 5) adds a server cap, LRU eviction, an RSS budget and readiness levels per tool. D3 item 3 splits the file first, so those items change small, focused modules.

## What Changes

- Split `ServerHandle` into three internal modules next to it in `src/lsp/`:
  - `server-supervisor.ts`: the process, the JSON-RPC client, the state machine, engine fallback, crash and restart, shutdown, stderr tail, and `request` with its timeout.
  - `server-diagnostics.ts`: the diagnostics read for one server and the `publishDiagnostics` handler, on top of the existing `DiagnosticsCache`.
  - `server-readiness.ts`: the readiness strategy of one server (quiet rule or pull rule), the readiness pulls after `didOpen`, the `$/progress` handler and the wait with abort.
- `server-handle.ts` stays as a thin facade with the same public API. It owns the `DocumentStore`, wires the three modules together, and builds `statusInfo`.
- Pure refactor: no behavior change, no new setting, no new output text. Callers in `src/core/` and `src/tools/` do not change. Existing tests pass without edits.
- Not in this change: the Java first-call wait, `ServiceReady`, the "importing" state, the server cap and LRU, and readiness levels per tool. They belong to items 4 and 5.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. No requirement changes, so the change sets `skip_specs: true`. The `lsp-lifecycle` and `diagnostics` specs describe behavior, not files, and stay true as written (`HandleTimeouts.requestMs` keeps its name).

## Impact

- Code: `src/lsp/server-handle.ts` (shrinks to the facade); new `src/lsp/server-supervisor.ts`, `src/lsp/server-diagnostics.ts`, `src/lsp/server-readiness.ts`. No change to `readiness.ts`, `pull-readiness.ts`, `diagnostics.ts`, `document-store.ts` or `client.ts`.
- Public API of `ServerHandle`, `HandleTimeouts`, `DEFAULT_TIMEOUTS`, `ServerHandleDeps` and `ServerStatusInfo`: unchanged for callers. `caps` and `readiness` become read-only getters (nothing outside the class writes them today).
- Tests: no test file changes; `bun run verify` is the gate.
- No dependency, schema, tool output or docs change.
