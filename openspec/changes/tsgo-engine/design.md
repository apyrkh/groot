## Context

See proposal.md for why. Current state:

- `LanguageProvider.engine()` returns one `Engine`. The TS provider picks it once at startup from `GROOT_TS_ENGINE` (ts-ls or vtsls). The choice cannot depend on the root.
- `ServerHandle.launch()` runs `engine.prepare()`, spawns, and runs `initialize`. A failure throws out of `ServerHandle.start()`; there is no second try.
- `Readiness` (A5 rule) is created in the handle constructor and fed by `$/progress`, `publishDiagnostics` for open files, and `noteOpen()`.
- `handle.diagnostics()` uses standard pull when `caps.pullDiagnostics`, returns its first answer as fresh, and only the engine-pull path (`setup.pullDiagnostics`, ts-ls and vtsls) has the "pull again until two answers match" settle loop.
- S4 and a probe on the single fixture with `typescript@7.0.2`: tsgo answers `initialize` in about 30 ms and the first pull in about 50 ms; it sends no `$/progress` and no push for source files; it uses its own file watcher ("client lacks dynamic watch registration") and sees a disk edit to a file that is not open about 90–100 ms later; hover is plain text; `shutdown` answers `null` with no params.
- `node_modules/typescript/bin/tsc` is a small Node script that replaces itself (`process.execve`) with the native binary from `@typescript/typescript-<platform>-<arch>`. `process.execve` exists in Node 22.15+ and in Bun 1.4, so starting it through the runtime that runs groot gives one native process.

## Goals / Non-Goals

**Goals:**

- A `tsgo` engine with project-first binary resolution and a per-root choice.
- A readiness strategy chosen by the engine, with no change to the A5 rule.
- A generic engine fallback in the lifecycle code, with one warning line.
- Correct and fresh diagnostics on tsgo.
- The C8 "Done when" on Bun and Node.

**Non-Goals:**

- tsgo as the default for TS 6 workspaces (v0.3, after Linux CI).
- A bundled TypeScript 7.
- Finding a native `tsgo` binary (for example from `@typescript/native-preview`): only `tsc` from TypeScript 7.
- Any change to A5 step 3 (dependents), to tool code, or to tool output for ts-ls.
- Re-running the benchmarks.

## Decisions

### 1. Engine list on the provider (A3 "engine list")

`LanguageProvider.engine(): Engine` becomes `engines(ctx: EngineContext): Promise<Engine[]>`: the engines to try for this root, in order. The handle tries them in order. Why not a `fallback` field on `Engine` or an "auto" engine that picks inside `prepare()`: the choice depends on the root (TS 7 or not), and the status name must be the engine that really runs; an "auto" engine would hide which one runs, and a fixed `fallback` would still need a per-root choice. The list is what A3 names as the provider extension point.

TS provider rules are in the `ts-provider` spec. The workspace version is read from `<root>/node_modules/typescript/package.json` (one small read per start, shared with `pickTypeScript`).

### 2. Fallback in `ServerHandle.start()`

`start()` gets the list, then for each engine: `prepare()`, spawn, `initialize`. On failure, when another engine is left and groot is not shutting down: stop the process (kill, close the client, wait for the exit), reset the start state (setup, caps, stderr tail), log one warning `[lsp:ts] tsgo could not start: <first line of the reason>; using typescript-language-server`, and try the next one. While a fallback is left, a process exit during start is logged at debug, not as an error, so the warning stays the only line. The handle keeps the engine that runs; `statusInfo()` and restarts use it.

A new optional `ServerHandleDeps.onEngine(name)` tells the registry which engine is being tried, so a `starting` status line names it. Before the list is known (one file read), the name is empty and the formatter leaves the engine out of the line.

### 3. Readiness strategy

- `EngineSetup.readiness?: "pull-diagnostics"`; missing means the A5 rule.
- A small `ReadinessTracker` interface (`busySince`, `reset`, `onProgress`, `onDiagnostics`, `noteOpen`, `isReady`, `waitReady`) in `src/lsp/readiness.ts`; the existing `Readiness` class implements it unchanged.
- New `PullReadiness` in `src/lsp/pull-readiness.ts` (pure, injected clock): `beginPull()` returns a token and marks the server busy; `endPull(token)` ends it; ready = at least one pull answered and none pending. `reset()` drops the pending tokens, so an answer from before a restart cannot count. Progress and push are ignored.
- The handle creates the tracker after `initialize`: `PullReadiness` when the setup asks for it and `caps.pullDiagnostics` is true, else `Readiness`. On each `didOpen` (and for each document re-opened after a restart) it sends `textDocument/diagnostic` for that file straight on the client and calls `endPull` on the answer or the error. For `Readiness`, it calls `noteOpen()` as today.
- No quiet time after the pull: the answer means the server has loaded the project for that file (S4 `tsgo+pullrule`: references complete 5/5 after dependents).

### 4. Diagnostics on tsgo

The standard pull path in `handle.diagnostics()` uses the same settle loop as the engine-pull path when the engine gives `diagnosticsMayLag`. tsgo gives `diagnosticsMayLag: () => true`: groot has no cheap way to list tsgo's program files (its `custom/projectInfo` gives only the tsconfig path), so every call pulls once more and stops when two answers match. Its watcher saw one edit about 95 ms late, but back-to-back edits about 145 ms late (macOS), more than the 120 ms default wait, and a test caught a stale "clean" answer. So the engine also gives `EngineSetup.diagnosticsSettleMs: 250`, which the handle uses when it is longer than `diagSettleMs`. Engines that give no `diagnosticsMayLag` keep today's single standard pull. ts-ls and vtsls do not have the pull capability, so their path does not change; the `tsserverRequest` code stays in their engines.

### 5. Binary and start command

- Workspace: `<root>/node_modules/typescript` with version ≥ 7 and `bin/tsc` → `runtime.execPath bin/tsc --lsp --stdio` (like the bundled ts-ls). It needs no `node` on `PATH` and `execve` leaves one native process.
- `PATH`: `which tsc`, then `realpath`; the package is the parent of its `bin` directory; it must be `typescript` with version ≥ 7. Spawned directly.
- `GROOT_TS_SERVER_PATH` with `GROOT_TS_ENGINE=tsgo`: spawned directly; the version is read the same way when it can be, else `?`.
- Not found: one-line error, which becomes the fallback warning.

### 6. Tests

- A TS 7 fixture is a copy of `single` or `monorepo` with `node_modules/typescript` linked to the repo's own `typescript@7` dev dependency (`copyFixture(name, { ts7: true })`). The native binary resolves from the repo's `node_modules` through the realpath. No new dependency.
- Unit (fake server): `PullReadiness` with the fake clock; the handle with a pull-strategy fake engine (ready on the pull answer, dependents wait for all pulls, progress ignored); fallback (a broken first engine, then the fake engine; one warning line; status names the second engine); no fallback left; `shutdown`/`exit` without `params` (the fake server writes a stderr line when they carry a `params` key, and the wire bytes in an `LspClient` test).
- TS provider: the choice per root, tsgo resolution (workspace, `PATH` TS 7, `PATH` TS 6 skipped, override), status detail.
- Real tsgo: readiness, definition, monorepo dependents + references, restart, dispose; tool goldens (`tsgo-*`) for definition, hover, references, diagnostics (including the never-opened dependency case) and rename; status line; a broken tsgo (`GROOT_TS_ENGINE=tsgo`, `GROOT_TS_SERVER_PATH` to a script that exits 1) → ts-ls answers and one warning line.
- e2e on Bun and Node: the tools on the TS 7 single fixture, and `groot_status` shows `tsgo`.

## Decisions without the user

- **`GROOT_TS_SERVER_PATH` keeps ts-ls as the auto default.** With the override set and `GROOT_TS_ENGINE` unset, groot uses ts-ls even on a TS 7 workspace: the override has meant "the ts-ls binary" since v0.1, and passing it to `tsc` would always fail. To point at a TS 7 `tsc`, set `GROOT_TS_ENGINE=tsgo` too. The fallback ts-ls never uses the override.
- **The TS 7 line in `pickTypeScript` is info, not a warning.** It now shows only when ts-ls or vtsls was asked for on a TS 7 workspace, or as the tsgo fallback (which already has its warning). This keeps the fallback at exactly one warning line.
- **Unknown `GROOT_TS_ENGINE` means "default choice"** (auto), not "ts-ls", since the default is now per root.
- **Start through the runtime.** The workspace `tsc` script runs under `runtime.execPath`, not through its `#!/usr/bin/env node` line, so `bunx` users need no Node. A `PATH` or override binary is spawned directly.
- **Only `tsc` from TypeScript 7 counts on `PATH`.** A `tsc` whose package version cannot be read, or is below 7, is skipped.
- **tsgo diagnostics always settle once more, with a 250 ms wait** instead of guessing which files changed. Measured warm p50 of `lsp_diagnostics` on the TS 7 single fixture: 253 ms (ts-ls: 1 ms, it can stat its program files). The files of one call are pulled in parallel, so it is per call, not per file. A cheaper lag check (a capped walk of the root) is possible later if this matters.
- **tsgo references differ from ts-ls and are kept as they are.** With `includeDeclaration: false`, tsgo leaves out the import specifiers (`add: 2 refs in 2 files`, ts-ls: 4); with the declaration it includes them. Rename edits are equal. groot does not normalise engines; the tsgo goldens lock it.
- **The lifecycle harness also runs tsgo** (start, readiness, sync, restart, exit on Bun and Node), next to ts-ls and the fake server.
- **`docs/BENCHMARKS.md`: one limit line fixed.** It said "TypeScript 7 is not an engine yet"; it now says TS 7 workspaces use tsgo and the numbers are from ts-ls. Nothing was re-run.
- **The child's stderr stays at info level** as for every server (A5 hygiene); "one log line" counts warning and error lines.
- **Starting status line** names the engine being tried; before the list is known it shows no engine.

## Risks / Trade-offs

- [tsgo's watcher may be slower than 120 ms on a large repo or on Linux] → the settle loop stops on two equal answers, so a lag over 120 ms can return the old answer. Same limit as ts-ls today. Linux CI runs the "never-opened dependency" test.
- [Opening up to 12 dependents sends 12 pulls] → each is about 100 ms on tsgo (S4) and they run in parallel.
- [tsgo on Linux is not measured] → CI runs the tsgo tests on ubuntu; the bun.lock has the linux platform packages.
- [Interface change `engine()` → `engines()`] → only internal callers and test providers use it.

## Migration Plan

No user migration. A TS 7 workspace that used ts-ls with bundled TS 6 now gets tsgo; `GROOT_TS_ENGINE=ts-ls` restores the old behaviour.
