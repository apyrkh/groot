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

tsgo learns of disk edits to files groot has not opened from its own watcher: about 145 ms late on macOS, more under load. A fixed settle wait (the first build: pull again after 250 ms until two answers match) returned a stale answer about once in 15 runs of the tool tests, when the watcher was later than the wait. tsgo applies a client `workspace/didChangeWatchedFiles` at once (probe: the next pull is fresh in 30 of 30 edits, created and deleted files too). So:

- The tsgo engine's `diagnosticsMayLag` scans the root before each pull (`src/providers/ts/disk-changes.ts`): source, declaration and `.json` files, skipping the provider's ignored dirs, at most 5000 files. It compares mtime and size with the last scan and sends the created, changed and deleted files (on the first scan: those changed in the last 2 s), except open documents, as one `workspace/didChangeWatchedFiles`. It answers "no lag", so one pull follows. Overlapping calls share one scan.
- On standard pull, the handle runs the engine's lag check before the pull (so the notification goes first), and settles only when it says "may lag". Over the cap it does, and the engine's `diagnosticsSettleMs: 250` is used as before.
- Engines without `diagnosticsMayLag` keep today's single standard pull. ts-ls and vtsls do not have the pull capability, so their path does not change; the `tsserverRequest` code stays in their engines.

### 5. Binary and start command

- Workspace: `<root>/node_modules/typescript` with version ≥ 7 and `bin/tsc`.
- `PATH`: `which tsc`, then `realpath`; the package is the parent of its `bin` directory; it must be `typescript` with version ≥ 7.
- `GROOT_TS_SERVER_PATH` with `GROOT_TS_ENGINE=tsgo`: the version is read the same way when it can be, else `?`; a path that is not in a `typescript` package is spawned as given.
- For a `tsc` of a TypeScript package, groot starts the native binary `@typescript/typescript-<os>-<cpu>/lib/tsc` directly, found from the package dir upward as Node resolves it (pnpm layout too). The `bin/tsc` script replaces itself with that binary only where `process.execve` exists (Node 22.15+); on an older Node it runs it as a child, which groot's kill would not reach. When the platform package is not found, groot starts `bin/tsc` through `runtime.execPath`, so no `node` on `PATH` is needed.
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
- **Start the native binary directly** (review fix). groot finds `@typescript/typescript-<os>-<cpu>/lib/tsc` from the TypeScript package and spawns it, for the workspace, `PATH` and override cases. Only when it is not found does the `bin/tsc` script run, under `runtime.execPath`. `Runtime` gets `platform` and `arch`.
- **Only `tsc` from TypeScript 7 counts on `PATH`.** A `tsc` whose package version cannot be read, or is below 7, is skipped.
- **tsgo diagnostics: groot sends disk changes before the pull** (review fix, replaces the build's "always settle once more with a 250 ms wait", which was the cause of the flaky test: a watcher later than 250 ms gave two equal stale answers). A scan of the root (at most 5000 files) finds the changes and sends them as `workspace/didChangeWatchedFiles`; over the cap the 250 ms settle stays. Warm p50 of `lsp_diagnostics` on the TS 7 single fixture: 0.3 ms (was 253 ms; ts-ls: 1 ms). The scan alone: 1.4 ms for 156 files (this repo), about 50 ms for 3700 files. Dot dirs are skipped, as TypeScript's wildcard skips them. The stale-answer test passed 40 of 40 runs after the fix (it failed at run 15 of 15 before).
- **Readiness pulls: retry and timeout** (review fixes). A `ServerCancelled`/`ContentModified` answer is asked again (up to 3 times); a pull with no answer counts as answered after the readiness cap.
- **A failed start attempt leaves nothing behind** (review fix). Its readiness state and diagnostics cache are reset, and stderr lines of the discarded process no longer go into the next server's stderr tail.
- **Not changed (review notes, kept as they are):** the initialize timeout stays 30 s (a binary that exits fails over at once; a hung one waits 30 s, then falls back; tsgo answers in about 30 ms). `typescript` is looked up only in `<root>/node_modules` (no walk up), as for ts-ls since v0.1. A `tsc` on `PATH` that is a shell shim (Volta, asdf) is not followed.
- **tsgo references differ from ts-ls and are kept as they are.** With `includeDeclaration: false`, tsgo leaves out the import specifiers (`add: 2 refs in 2 files`, ts-ls: 4); with the declaration it includes them. Checked on the raw `textDocument/references` answer of `tsc --lsp --stdio` (from the declaration and from a use, both flags): it is tsgo's own answer, not groot's dedupe or filter. Rename edits are equal (the tsgo rename goldens are byte-equal to the ts-ls ones). groot does not normalise engines; the tsgo goldens lock it. Documented in `docs/BENCHMARKS.md` limits and README; a v0.3 note is in C3 (S4).
- **The lifecycle harness also runs tsgo** (start, readiness, sync, restart, exit on Bun and Node), next to ts-ls and the fake server.
- **`docs/BENCHMARKS.md`: one limit line fixed.** It said "TypeScript 7 is not an engine yet"; it now says TS 7 workspaces use tsgo and the numbers are from ts-ls. Nothing was re-run.
- **The child's stderr stays at info level** as for every server (A5 hygiene); "one log line" counts warning and error lines.
- **Starting status line** names the engine being tried; before the list is known it shows no engine.

## Risks / Trade-offs

- [A root over 5000 watched files] → the scan stops and the 250 ms settle is used, so a watcher later than that can still give the old answer there. Same kind of limit as ts-ls today. Linux CI runs the "never-opened dependency" test.
- [The scan costs time on every `lsp_diagnostics` call] → readdir plus one stat per watched file, capped at 5000 files (about 70 ms there); see "Decisions without the user".
- [Opening up to 12 dependents sends 12 pulls] → each is about 100 ms on tsgo (S4) and they run in parallel.
- [tsgo on Linux is not measured] → CI runs the tsgo tests on ubuntu; the bun.lock has the linux platform packages.
- [Interface change `engine()` → `engines()`] → only internal callers and test providers use it.

## Migration Plan

No user migration. A TS 7 workspace that used ts-ls with bundled TS 6 now gets tsgo; `GROOT_TS_ENGINE=ts-ls` restores the old behaviour.
