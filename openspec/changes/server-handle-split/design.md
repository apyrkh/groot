## Context

See proposal.md (Why). Current state of `src/lsp/server-handle.ts` (914 lines, one class `ServerHandle`):

- **Supervisor part (about 450 lines):** `start` with the abort hook, `startEngines` (engine fallback), `discardAttempt`, `launch` (spawn, `initialize`, `CLIENT_CAPABILITIES`), the plain handlers in `registerHandlers` (`workDoneProgress/create`, `registerCapability`, `workspaceFolders`, `workspace/configuration`, `logMessage`, other notifications to the engine), `readStderr` and the stderr tail, `onProcessExit`, `restart`, `fail`, `withStderr`, `shutdown`/`doShutdown`, `killNow`, `usable`, `request` (timeout, `failureShown`), `notify`, `race`, `engineName`, `firstLine`.
- **Diagnostics part (about 130 lines):** `diagnostics()` (standard pull, engine lag check, engine pull, `settle`, push fallback through `DiagnosticsCache`), `settle`, `sleep`, the `publishDiagnostics` handler, and the cache calls in `sendDidOpen/Change/Close` and on reset.
- **Readiness part (about 90 lines):** the `readiness` tracker field, `chooseReadiness` (`Readiness` or `PullReadiness`), `afterOpen` (readiness pulls with retries and the cap), the `$/progress` handler with the engine's `ignoreProgress` tokens, `waitReady` with abort.
- **Facade part (about 200 lines):** deps, `HandleTimeouts`, `DEFAULT_TIMEOUTS`, `ServerStatusInfo`, getters, `statusInfo`, engine flags (`callHierarchyPerProject`, `workspaceSymbolPerProject`, `implementationFromUseSites`), `workspaceSymbols`, the `DocumentStore` and its callbacks, `sync`, `open`, `openPaths`, `isOpen`, `openVersions`, `snapshot`.

The pure parts already live in their own files: `readiness.ts` (`Readiness`, `Clock`, `ReadinessTracker`), `pull-readiness.ts`, `diagnostics.ts` (`DiagnosticsCache`), `document-store.ts`. Callers (`src/core/registry.ts`, `tool-core.ts`, `workspace.ts`, `dependents.ts`, `src/tools/*`) use only the `ServerHandle` API. Tests use `ServerHandle.start` with the fake server; `test/lsp/server-handle.test.ts` also reads `h.readiness` (instance checks, `isReady`, `onProgress`) and `h.caps`.

## Goals / Non-Goals

**Goals:**

- Three focused modules with a small API each, so items 4 and 5 change one module at a time.
- Same behavior, same event order, same public API. Existing tests pass with no edits.
- Code moves almost line by line; the modules read the supervisor's live state instead of copies.

**Non-Goals:**

- No Java first-call wait, no `ServiceReady` tracker, no "importing" state, no server cap, no LRU, no readiness levels per tool.
- No change to `readiness.ts`, `pull-readiness.ts`, `diagnostics.ts`, `document-store.ts` or `client.ts`.
- No new generic abstraction (no event bus, no plugin interface, no base class).
- No test reorganization.

## Decisions

### 1. Files and what moves where

- **`src/lsp/server-supervisor.ts`, class `ServerSupervisor`:** one language server process and its client. Gets everything in the supervisor part above, plus the fields `state`, `failure`, `failureShown`, `launchAt`, `restarts`, `lastCrashAt`, `restartPromise`, `setup`, `engine`, `fallbackLeft`, `proc`, `client`, `procExited`, `stopping`, `stopPromise`, `stderrTail`, `caps`.
- **`src/lsp/server-diagnostics.ts`, class `ServerDiagnostics`:** diagnostics of one server. Gets the diagnostics part, `SETTLE_ROUNDS`, `sleep`, and owns the `DiagnosticsCache`.
- **`src/lsp/server-readiness.ts`, class `ServerReadiness`:** readiness of one server. Gets the readiness part and `PULL_RETRIES`.
- **`src/lsp/server-handle.ts`, class `ServerHandle`:** the facade. Keeps the facade part, the `DocumentStore`, `sendDidOpen/Change/Close`, and the wiring.

The `server-` prefix keeps the per-server parts together and leaves the existing pure files (`readiness.ts`, `diagnostics.ts`) pure. Alternative: put the glue into `readiness.ts` and `diagnostics.ts`. Rejected: those files are clock-only and unit-tested without a client; mixing in `LspClient` and engine setup would blur that.

### 2. Public API of each module

Names may change a little during the build; the boundaries may not.

`server-supervisor.ts`:

```ts
export type ServerState = "starting" | "running" | "restarting" | "failed" | "stopped";
export interface SupervisorTimeouts { shutdownMs; exitMs; initMs; requestMs; crashResetMs } // doc comments move with them
export function engineName(engine: Engine): string;
export interface SupervisorHooks {
  /** New client, before `initialize`: add your handlers. */
  attach(client: LspClient, setup: EngineSetup): void;
  /** A failed start attempt was discarded, or a restart begins: drop the old server's state. */
  reset(): void;
  /** A restart's `initialize` is done: re-open the documents. */
  restarted(): void;
}
export class ServerSupervisor {
  constructor(deps: { runtime; logger; provider; root; startFile?; clock; timeouts: SupervisorTimeouts; onEngine? }, hooks: SupervisorHooks);
  start(signal?: AbortSignal): Promise<void>; // engines with fallback; on failure: kill, throw with stderr
  readonly state: ServerState; caps: ServerCaps; setup?: EngineSetup; engine?: Engine;
  client?: LspClient; pid?: number; launchedAt: number; failure: string; failureShown: boolean;
  lastStderr(n?: number): string[];
  usable(): Promise<void>;
  request<T>(method: string, params?: unknown, signal?: AbortSignal): Promise<T>;
  notify(method: string, params?: unknown): void;
  shutdown(): Promise<void>;
}
```

`server-readiness.ts`:

```ts
export class ServerReadiness {
  constructor(deps: { clock; quietMs; capMs; toFileUri(path): string; server: Pick<ServerSupervisor, "client"> });
  readonly tracker: ReadinessTracker;        // Readiness until `choose` picks PullReadiness
  choose(setup: EngineSetup, caps: ServerCaps): void; // was chooseReadiness
  attach(client: LspClient, setup: EngineSetup): void; // $/progress with ignoreProgress tokens
  opened(path: string): void;                // was afterOpen
  onDiagnostics(): void;
  reset(): void;
  wait(signal?: AbortSignal): Promise<ReadinessResult>; // cap = provider capMs, abort = CancelledError
}
```

`server-diagnostics.ts`:

```ts
export interface DiagnosticsTimeouts { diagQuietMs; diagCapMs; diagSettleMs }
export class ServerDiagnostics {
  constructor(deps: {
    clock; logger; providerId; runtime; timeouts: DiagnosticsTimeouts;
    server: Pick<ServerSupervisor, "client" | "state" | "caps" | "setup" | "request">;
    docs: Pick<DocumentStore, "has" | "version">;
    onOpenDocPublish(): void;                // the facade passes readiness.onDiagnostics
  });
  attach(client: LspClient): void;           // publishDiagnostics
  noteChange(path): void; drop(path): void; clear(): void;
  read(path: string, version: number, signal?: AbortSignal): Promise<DiagnosticsResult>;
}
```

`server-handle.ts` keeps today's exports. `HandleTimeouts` becomes `interface HandleTimeouts extends SupervisorTimeouts, DiagnosticsTimeouts {}`; `DEFAULT_TIMEOUTS` stays here. `caps` and `readiness` become getters (`sup.caps`, `ready.tracker`).

Why pass the supervisor (as a narrow `Pick`) and not callbacks: the moved code reads `this.client`, `this.state` and `this.setup` live, to tell a stale client after a restart from the current one. Reading the same fields on the supervisor keeps that logic word for word. Copies or snapshot callbacks would be a new source of bugs.

### 3. Wiring and event order (must not change)

- Construction: the facade builds the supervisor with hooks that call the readiness and diagnostics modules, then builds those two with the supervisor. No module imports `server-handle.ts`, so there is no import cycle.
- `attach` hook (after the client is created, before `initialize`): the supervisor registers its plain handlers, then `readiness.attach(client, setup)` and `diagnostics.attach(client)`. All handlers are registered before the first message can arrive, as now.
- Start: `ServerHandle.start` calls `sup.start(signal)`, then `ready.choose(sup.setup, sup.caps)`. Today `chooseReadiness` runs right after `launch` and before `state = "running"`; between them there are only promise steps, so no server message can be handled in between, and nobody holds the handle yet. Same result.
- `reset` hook = `readiness.reset()` then `diagnostics.clear()`, called where today's code calls them: in `discardAttempt` and at the start of `restart`.
- `restarted` hook = for each open document, `sendDidOpen` then `readiness.opened(path)`, then the supervisor sets `running` unless stopping (today's order).
- `publishDiagnostics`: open-document check, then `onOpenDocPublish` (readiness), then the version check, then the cache (today's order).
- `DocumentStore` callbacks stay in the facade: `open` = `sendDidOpen` + `readiness.opened`; `change`/`close` = `sendDidChange`/`sendDidClose`. Its gate is `sup.usable()`.
- `diagnostics(path)` in the facade: `await sup.usable()`, the "document is not open" check, then `diags.read(path, version, signal)`. `waitReady(signal)`: `await sup.usable()`, then `ready.wait(signal)`.

### 4. How items 4 and 5 fit later (not built now)

- Java first-call wait (30 s, a provider setting): only `ServerReadiness.wait` and the provider's readiness config change.
- `ServiceReady` readiness: a new tracker picked in `ServerReadiness.choose`, fed through `ServerReadiness.attach`. Item 4 decides how the engine's `language/status` reaches it.
- "importing" in `lsp_status`: a field from `ServerReadiness` in `statusInfo`.
- `server-budget`: eviction uses `ServerHandle.shutdown` and `pid` as today; readiness levels per tool go into `ServerReadiness`.

### Decisions without the user

The product owner approved these on 2026-12-02, on the user's delegation. The three open questions of the proposal were decided with their defaults:

1. New files `server-supervisor.ts`, `server-readiness.ts`, `server-diagnostics.ts`; the pure `readiness.ts` and `diagnostics.ts` stay unchanged.
2. Tests stay as they are and go through the facade; no test file changes. Splitting test files is out of scope.
3. Core and tools keep using only `ServerHandle`.

Made during the build (inside the boundaries above):

- The supervisor keeps its state in private fields and shows it through read-only getters: `state`, `caps`, `setup`, `engine`, `client`, `pid`, `failureMessage`, `launchedAt`, `failureReported` (the last three have the facade's names, so the facade only forwards them).
- `ServerSupervisor.start` sets `running` at its end, as `ServerHandle.start` did; the facade then calls `ready.choose(sup.setup, sup.caps)`. Only promise steps lie between them (Decision 3).
- `ServerReadiness` gets the provider's `quietMs` and `capMs` as numbers, not the provider.
- `server-handle.ts` re-exports `engineName`, so its exports stay the same.

Earlier, in the proposal:

- File names `server-supervisor.ts`, `server-diagnostics.ts`, `server-readiness.ts`, with `ServerHandle` as the facade that callers keep using.
- The modules get the supervisor as a narrow `Pick` type, not callbacks or copies.
- Timeouts are split by owner (`SupervisorTimeouts`, `DiagnosticsTimeouts`); `HandleTimeouts` extends both, so `Partial<HandleTimeouts>` callers do not change.
- No test file changes; unchanged tests are the proof of no behavior change.
- `engineName` moves to the supervisor (only the handle uses it).

## Risks / Trade-offs

- [A subtle order change in restart, fallback or publish handling] → Keep the order in Decision 3; the fake-server tests cover restart, fallback, readiness reset, stale publishes and pull readiness after a crash.
- [A module keeps a stale client reference after a restart] → Always read `server.client` at use time, as the old code read `this.client`; capture it only where the old code did (`diagnostics`, `afterOpen`).
- [An import cycle through `server-handle.ts`] → Sub-modules import only `server-supervisor.ts` and the pure files; `HandleTimeouts` is built in the facade from the two smaller interfaces.
- [The supervisor is still the largest file, about 450 lines] → Accepted: it is one job (process and protocol lifecycle). Splitting out the stderr tail would add a file for about 40 lines.
- [`git blame` loses history on moved lines] → Accepted; the commit message names the source file.
