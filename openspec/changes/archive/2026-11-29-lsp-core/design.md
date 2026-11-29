## Context

- See proposal.md for why. Requirements are in the five delta specs.
- Today `src/` has only the scaffold: `cli.ts`, `server.ts` (empty `tools/list`), `logger.ts`, `stdio-guard.ts`, and `runtime/` (stderr, env, console, stdin close, signals, exit).
- Lint (`biome.json`) already forbids `node:*`, `Bun` and `process` outside `src/runtime/`, and `console.log` everywhere. Tests may use Node APIs.
- The dev `typescript` is 7 (native `tsc` for typecheck). Both TS engines need TS ≤ 6.
- Spike facts used here (A7): many progress tokens per start; first `$/progress` end is too early; cross-package references need one open file per dependent project; one `node:child_process` backend works on both runtimes; write one buffer per message and respect `drain`; read with a chunk list; always drain stderr; Bun's `pathToFileURL` leaves `@` raw; shutdown = `shutdown`, `exit`, wait 3 s, SIGKILL.

## Goals / Non-Goals

**Goals:**
- A core that later items only extend: `document-sync` adds the full `DocumentStore`, tools add specs and formatters.
- Every lifecycle path tested against a fake server and the real `typescript-language-server`, under Bun and Node.

**Non-Goals:**
- No tools in `tools/list`. The five tools arrive in `read-tools`, `lsp-diagnostics`, `lsp-rename`.
- No A2 symbol resolution, no stat-based sync, no LRU, no `didChange` (all `document-sync`).
- No retry-on-empty or "stable count" (tool level, `read-tools`).
- No diagnostics cache or wait (`lsp-diagnostics`). Diagnostics are only seen as a readiness signal.
- No CLI, no daemon, no client counting (Part B).

## Decisions

### Modules

```
src/
  cli.ts                composition root: runtime, logger, providers, core, MCP front-end
  mcp/server.ts         MCP Server: tools/list from the tool table, tools/call → ToolCore.run
  mcp/roots.ts          root resolution: MCP roots/list, else runtime.cwd(); list_changed refresh
  core/tool-core.ts     createToolCore(deps) → { run, tools, dispose }
  core/args.ts          ArgSpec/ToolSpec types, toJsonSchema(), validateArgs()
  core/registry.ts      ProviderRegistry: key, lazy start, idle timers, failed keys, dispose()
  core/root-key.ts      realpath key; outside-root file → git toplevel or provider root marker
  core/dependents.ts    scan + group + open-one-per-project, language-neutral
  core/notes.ts         warmingNote(elapsedMs) and short error texts
  lsp/framing.ts        Content-Length encode (one buffer) and decoder (chunk list, byte offsets)
  lsp/client.ts         JSON-RPC: requests with id/abort, notifications, server-request handlers
  lsp/readiness.ts      progress-token tracker, quiet timer, cap; pure, clock injected
  lsp/server-handle.ts  one running server: spawn, initialize, caps, open docs, restart, shutdown
  lsp/caps.ts           parse server capabilities into plain values
  providers/types.ts    LanguageProvider, Engine, ReadinessConfig interfaces
  providers/ts/index.ts TS provider: extensions, languageIds, root markers, project key, ignores
  providers/ts/engines.ts ts-ls and vtsls engines: binary names, args, init options, config, hooks
  providers/ts/typescript.ts pick workspace TS (<7 with tsserver.js) or bundled TS 6
  runtime/types.ts      + spawn, readFile, stat, readdir, realpath, exists, which, cwd,
                          toFileUri/fromFileUri, resolvePackageDir
```

`src/server.ts` moves to `src/mcp/server.ts`. Only `src/mcp/` and `src/cli.ts` may import `@modelcontextprotocol/*` (biome `noRestrictedImports` pattern with an override).

### ToolCore and argument spec
- `ToolSpec = { name, description, args: ArgSpec[], run(ctx, args) → Promise<{ text, isError? }> }`. `ArgSpec = { name, type, required?, default?, min?, max?, enum?, description }`.
- `toJsonSchema` and `validateArgs` live in the core because JSON Schema is not MCP-specific, and a CLI front-end will reuse validation. Validation errors are one line: `bad argument "line": expected number`.
- `ctx` gives a tool `{ root, signal, logger, server(file) }`. `server(file)` resolves the provider and key, acquires the handle, opens the file (minimal `didOpen`), waits for readiness, and returns `{ handle, warmingMs? }`. Tools in later items build on this.
- `run` wraps everything in try/catch and an abort check. The table is passed in; production passes `[]` in this item.

### Registry and lifecycle
- Key `${realpath(root)}\0${languageId}`. A start promise is stored per key, so concurrent first calls share it.
- Each handle has `inFlight` and a resettable idle timer (`idleMs`, default 600 000, injected for tests; `unref`'d). The timer fires only when `inFlight === 0`.
- Crash: on an exit not caused by us, reject pending requests with `ts server crashed and was restarted — retry`, then restart once: spawn, initialize, re-open tracked docs, reset readiness. Second crash → key is failed for the process lifetime; calls return `ts server crashed twice:` plus the last 10 stderr lines.
- `dispose()`: mark disposed, clear timers, shut down all handles in parallel: `shutdown` (2 s timeout), `exit`, wait for exit up to 3 s (injected), then SIGKILL. Idempotent.
- The front-end wraps `core.dispose()` + `server.close()` in a 5 s cap, then exits.

### Readiness (S2)
- `Readiness` tracks begun and ended progress tokens, the time of the last progress message, and whether diagnostics arrived for an opened URI. All times come from an injected clock, so unit tests are exact.
- `waitReady(capMs)` resolves `{ ready: true, ms }` when: begun > 0, all ended, quiet ≥ `quietMs`; or no begin seen, diagnostics seen, quiet ≥ `quietMs`; else `{ ready: false, ms }` at the cap.
- A new begin after ready flips back to busy. Dependent opening relies on this: it opens files, then calls `waitReady` again; tsserver starts new progress tokens as it loads projects.
- Grace: right after an open, wait at least `quietMs` before judging, so a begin that has not arrived yet is not missed.
- `ReadinessConfig = { quietMs: 500, capMs: 15000 }` comes from the provider (A3 "readiness strategy"); only one strategy exists now.

### Open dependent projects (S2)
- `openDependents(handle, identifier)`: walk the server root with `readdir`, skip the provider's ignored dirs and files over 1 MB, keep the provider's extensions, test `includes(identifier)` first and a whole-word regex second.
- Group by `provider.projectKey(relPath)`. TS: nearest `package.json` dir + `spec` | `build` (same rule as `spikes/s2-variants.ts`, which gave 0 missing references in 10/10 runs).
- Skip groups that already have an open doc. Sort paths, open the first per group, cap 12. If anything was opened, `waitReady` again.
- Returns `{ opened, capped, ms }`. A walk limit of 50 000 files stops runaway scans and sets `capped`.
- Alternative: `workspace/symbol` or tsconfig `references` parsing. Rejected: the text scan is what S2 measured, and it needs no language knowledge in the core.

### LSP client and framing
- One `node:child_process` backend for both runtimes (S3). `spawn` returns `{ pid, write(bytes) → Promise<void>, onStdout, onStderr, onExit, kill(sig) }`; `write` waits for `drain` when needed.
- Decoder keeps a chunk list and parses the header by bytes, so split headers and split UTF-8 are safe.
- Abort: on signal, send `$/cancelRequest` and reject with an abort error.
- Server requests: `window/workDoneProgress/create` → null; `workspace/configuration` → engine settings per item; `client/registerCapability` and `unregisterCapability` → null; `workspace/workspaceFolders` → the root; else `-32601`.
- Notifications: `$/progress` → readiness; `textDocument/publishDiagnostics` → readiness (and later the diagnostics cache); `window/logMessage` → debug log; engine hook for the rest (`$/typescriptVersion` → info log).
- URIs: `toFileUri` always escapes `@` as `%40` (same as Node); maps are keyed by `fromFileUri(uri)`.

### Open documents (minimal)
- The handle keeps `Map<path, { languageId, version, text }>` and sends `didOpen` once per path. Restart re-opens this set. `document-sync` will add stat checks, `didChange`, LRU and `didClose` on top of it.

### TS provider
- Engine id from `GROOT_TS_ENGINE`, binary override from `GROOT_TS_SERVER_PATH`. `cli.ts` reads both through the runtime and passes them to `createTsProvider(opts)`, so the provider never reads env itself.
- Binary order: override → `<root>/node_modules/.bin/<bin>` → `which(bin)` → bundled (`resolvePackageDir("typescript-language-server")`, ts-ls only). `which` is injected, so tests do not depend on the machine's PATH.
- TypeScript: `<root>/node_modules/typescript/package.json` version < 7 and `lib/tsserver.js` exists → workspace; else bundled TS 6 via `resolvePackageDir`. Version ≥ 7 → one warning. We always pass the path explicitly, so the engine never guesses.
- Bundled TS 6 is the dependency `"typescript-6": "npm:typescript@6.0.3"`, because the name `typescript` is the dev TS 7. ts-ls is `typescript-language-server@6.1.0` (S1 version).

### Fake LSP server (`test/fake-lsp/server.ts`)
- Run as a child with `bun` in every test, also when groot runs on Node: the child's runtime does not matter; groot's spawn path does.
- Scenario from a JSON env var. Supports: initialize with chosen capabilities (number or object sync); N progress tokens with begin/end delays, or one that never ends, or none; `publishDiagnostics` after a delay; `workspace/configuration` request to the client; canned `definition`/`references`; a slow request that honours `$/cancelRequest`; crash after initialize, on the Nth request, or on `fake/crash`; ignore `shutdown` (hang); stderr lines and a stderr flood; replies split into tiny chunks; `fake/state` request that returns received messages and open documents.
- A test-only provider (`.fake` files, languageId `fake`) drives it, which also proves the provider interface has no TS in it.

### Tests
- **Unit (bun test):** framing, args/schema, readiness with a fake clock, caps parsing, URI with `@`, registry key (symlink, outside root), TS provider (binary order, TS pick, TS 7 warning, vtsls config, project key, language ids), notes text.
- **Fake server (bun test, real runtime adapter):** lazy start, one spawn for concurrent calls, readiness cases, server requests, cancel, crash restart + re-open, second crash error, idle shutdown, dispose, hung server kill, stderr prefix and flood, dependents (groups, skip open, cap).
- **Real engine (bun test, 30 s timeouts):** fixtures `test/fixtures/single/` and `test/fixtures/monorepo/` (three packages, project references). Start + readiness + correct definition; dependents then complete cross-package references; SIGKILL the server → restart and answer; dispose → server and `tsserver` children gone (children found with `ps` before dispose).
- **Runtime parity:** `test/integration/harness.ts` runs the start, readiness, restart and exit cases with `detectRuntime()`. A test bundles it with `bun build --target node` and runs it with `bun` and `node` (from `runtimesUnderTest()`); it prints one JSON result line per case on stdout. CI e2e-node job also runs this test.
- **Architecture:** lint probe for `@modelcontextprotocol/*` in `src/core/`; a scan test that fails on `cwd(`, `process.`, or `@modelcontextprotocol` in `src/core`, `src/lsp`, `src/providers`.
- **E2E (existing file):** `tools/list` still empty; `tools/call` unknown tool → `isError: true`; stdout pure; exit 0 on stdin close.

### Decisions without the user
- Module layout above, and moving `src/server.ts` to `src/mcp/`.
- `toJsonSchema` and `validateArgs` in the core, not in the MCP front-end.
- All calls that need a server wait for full readiness (cap 15 s), including `definition`. S2 shows definition is right earlier, but one rule is simpler; revisit if warm-start latency matters.
- Readiness fallback for servers without progress: diagnostics + 500 ms quiet. Not in A5; needed for the fake server and future providers. ts-ls and vtsls always send progress (S2).
- Dependent scan: walk + text match in the core, project key in the provider, cap 12 files and 50 000 walked files, files over 1 MB skipped.
- Crash: pending requests fail (not replayed); a second crash makes the key failed for the process lifetime.
- Timeouts: `shutdown` reply 2 s, exit wait 3 s, front-end shutdown cap 5 s; last 50 stderr lines kept, 10 shown.
- Child stderr is logged at `info` with `[lsp:ts]`, as A5 says. If it turns out noisy, move it to `debug`.
- `GROOT_TS_SERVER_PATH` means the engine binary path (not `tsserver.js`).
- Always pass `tsserver.path` explicitly to ts-ls, so dev TS 7 in `node_modules` can never be picked by the engine.
- Bundled TS 6 under the npm alias `typescript-6`, pinned to 6.0.3; `typescript-language-server` pinned to 6.1.0.
- `vtsls` is not bundled and has no real-engine test in CI; only its settings are unit-tested.
- MCP root: first `file://` root only. Files in other roots get their own key via the outside-root rule.
- The fake server always runs under `bun`.

Choices made during the build:
- The registry key uses the provider id (`ts`), not the per-file languageId, so all TS and JS file types share one server per root. `.jsx` is still opened as `javascriptreact`.
- `LanguageProvider.projectKey(relPath, isProjectDir)` gets a callback instead of reading the disk, and the provider lists `projectMarkers` (TS: `package.json`). The core walk collects the directories that hold a marker. This keeps the provider pure and free of fs calls.
- Runtime adapter also got `execPath` and `pid`. The bundled `typescript-language-server` is started as `<execPath> <bin script from its package.json>`, so it works under Bun and Node without `node` on PATH. `pid` is sent as `processId`, so servers can exit when groot dies.
- `Logger` got `warn(message)`, written at info rank (shown by default, hidden by `GROOT_LOG=error`).
- Exit wait is counted from the start of shutdown: total time from `shutdown` to SIGKILL is `exitMs` (3 s), not 2 s + 3 s. With the 5 s front-end cap this means the kill always runs.
- A failed first start (for example, binary not found) is not remembered; the next call tries again. Only a second crash is remembered.
- Readiness fallback uses the time of the first diagnostics for an opened document; a `didOpen` starts a grace of `quietMs` before readiness is judged.
- `ctx.server(file)` returns `{ handle, provider, path, warmingMs? }`; `warmingMs` is set only when the cap was hit.
- Biome: pattern `@modelcontextprotocol/**` (a single `*` does not match deep imports). The override for `src/mcp/**` and `src/cli.ts` repeats the `node:*` pattern so that rule stays on there.
- Fixtures are excluded from biome and the root `tsconfig.json`; tests copy them to a temp dir first. Bundled TS 6 `tsc` is run with `node`.
- The runtime-parity harness is bundled into `.test-build/` (git-ignored), not `dist/`, so it never ends up in `npm pack`. It is still inside the repo, so the bundle finds `node_modules` the same way `dist/` does.
- Descendant processes in tests are found with `ps -axo pid=,ppid=` (works on macOS and Linux), not `pgrep`.
- The CI step for Node runs only `test/integration/harness.test.ts` (not the real-engine test, which runs on Bun in the main job). Its green run on the pull request cannot be checked before the PR exists (task 6.5).
- Spec text says the key is `(root, languageId)`; the code keys on `(root, provider id)`. No locked decision or scope change was needed.

Choices made in the ship review:
- `ctx.server(file)` opens the realpath of the file, so a symlinked root never opens one file under two URIs.
- `dispose()` kills a server that is still in `initialize` at once (abort signal into `ServerHandle.start`), because the front-end exits after 5 s.
- A failed restart kills the new process. A crash during `open()` re-checks the state before `didOpen`.
- The runtime adapter reports a child's exit after its stdout and stderr end (cap 200 ms), so the last stderr lines are in the crash error.
- The frame decoder skips a bad frame (bad JSON or no `Content-Length`) and reports it; a throwing notification handler is reported, not thrown into the stdout callback.
- A failed MCP `roots/list` is not cached; the next call asks again.
- tsserver children exit by themselves when `typescript-language-server` is killed (checked by the real-engine SIGKILL test), so no process-group kill is needed.

## Risks / Trade-offs

- [Full-readiness wait makes the first call 1.5–8 s] → It only happens once per server; the cap and the warming note keep it honest.
- [Text scan is slow on very large repos] → 50 000-file and 1 MB limits; it runs only before `references`/`rename`. A cache can come in `read-tools` if the benchmark shows a cost.
- [Opened dependent files will count against the 50-document LRU in `document-sync`] → Noted for `document-sync`; it may pin them or raise the cap.
- [Real-engine tests are slow or flaky in CI] → Small fixtures, 30 s timeouts, no assertion on "incomplete before dependents".
- [Package grows by about 26 MB] → Measured in S1, far below the 100 MB flag.
- [Finding `tsserver` children in tests] → `ps -axo pid=,ppid=` works on macOS and Linux (ubuntu-latest), so no `pgrep` is needed.

## Migration Plan

No users yet. `tools/list` stays empty, so MCP clients see no change. Rollback is reverting the PR.

## Open Questions

- Should `definition`/`hover` use an earlier readiness level later? Answer in `read-tools` with measured latency; it does not change this item.
