## Why

On a workspace with `typescript@>=7`, groot runs ts-ls with the bundled TS 6, so the agent gets answers from a different TypeScript than the project uses. Spike S4 (C3) showed the native TS 7 server (`tsc --lsp --stdio`) is about 10x faster to the first answer and correct on hono and typescript-eslint, but the shipped readiness rule waits the full 15 s cap on it. C8 item 5 makes it a third TS engine.

## What Changes

- New TS engine `tsgo`: `tsc --lsp --stdio` from the workspace TypeScript 7. The binary is found project first: `GROOT_TS_SERVER_PATH` (with `GROOT_TS_ENGINE=tsgo`), then the root's `node_modules/typescript` at version 7 or later, then a `tsc` on `PATH` that belongs to TypeScript 7 or later. No bundled TS 7.
- **Engine choice changes** (replaces the v0.1 rule "use the bundled TS 6 and warn"):
  - `GROOT_TS_ENGINE` unset: `tsgo` when the root has `typescript@>=7`, else `typescript-language-server` as today.
  - `GROOT_TS_ENGINE=tsgo`: the opt-in for TS 6 workspaces.
  - `ts-ls` and `vtsls` keep their meaning.
- Fallback: when `tsgo` cannot start (no TS 7 `tsc`, spawn error, exit or error during `initialize`), groot starts `typescript-language-server` instead and logs one warning line. `groot_status` shows the engine that runs.
- Readiness strategy per engine: for `tsgo`, a server is ready when it answered `textDocument/diagnostic` for every file groot just opened. The A5 rule for ts-ls and vtsls does not change. Dependents are still opened before references and rename.
- `lsp_diagnostics` on `tsgo` uses standard pull diagnostics. tsgo learns of disk edits to files groot did not open from its own watcher (about 150 ms late, more under load), so before each pull groot sends the changes it finds by a capped scan of the root as `workspace/didChangeWatchedFiles`. The `tsserverRequest` path stays in the ts-ls and vtsls engines.
- `groot_status` for tsgo: `tsgo · TS 7.0.2 (workspace)`.
- `shutdown` and `exit` stay without `params` (tsgo rejects `params: null`); a test locks it.
- A workspace TS 7 with an explicit ts-ls or vtsls now logs the bundled TS 6 choice at info level, not as a warning.
- README: one Configuration line for `tsgo`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ts-provider`: engine choice (auto `tsgo` for TS 7 workspaces, the `tsgo` opt-in, fallback to ts-ls), tsgo binary resolution, the TS 7 log line, tsgo status name and detail.
- `lsp-lifecycle`: readiness is an engine strategy (A5 rule or the pull-diagnostics rule); a start that fails tries the next engine; `shutdown`/`exit` carry no params.
- `server-status`: the engine shown is the engine that runs, after a fallback.

## Impact

- Code: `src/providers/types.ts` (engine list, readiness strategy), `src/providers/ts/engines.ts` and `index.ts` (tsgo engine, choice), `src/providers/ts/typescript.ts` (TS 7 info line, shared version read), `src/lsp/server-handle.ts` (engine list with fallback, readiness strategy, settle on standard pull when the engine asks for it), new `src/lsp/pull-readiness.ts`, `src/core/registry.ts` and `src/core/tool-core.ts` (engine name while starting).
- Tests: fake-server unit tests for the pull readiness strategy, the fallback and `shutdown` without params; TS provider tests for the choice and binary resolution; real-engine, tool and e2e tests on a TS 7 fixture (copies of the fixtures with the repo's `typescript@7` linked in) on Bun and Node; a broken tsgo falls back with one warning line. ts-ls goldens stay unchanged; tsgo goldens are separate.
- No new dependencies (the repo already has `typescript@^7.0.2` as a dev dependency). No new env var values beyond `GROOT_TS_ENGINE=tsgo`.
