## Context

See proposal.md (Why) and the specs. Current state that shapes the approach:

- `server-handle-split` gave each concern one module: `ServerSupervisor` (process, `CLIENT_CAPABILITIES`, handlers), `ServerReadiness` (strategy, `$/progress`, wait with the provider's `capMs`), `ServerDiagnostics`, and the facade `ServerHandle`. Its design Decision 4 says where Java plugs in: a new tracker picked in `ServerReadiness.choose`, fed through `ServerReadiness.attach`; the wait cap is the provider's readiness config; "importing" is a field of `statusInfo`.
- `ServerHandle.start` runs `sup.start()` then `ready.choose()`. A throw in `choose` leaves a running process with no handle (PR #28 review).
- Tools already get `warmingMs` when readiness hits its cap, and add a "warming up, retry" note to a normal answer. That works for TS and Python because they answer partly while loading. jdtls holds every request until its import ends (S7: the first references call waited 8.4 s), so the same path would block a call for cap + request time.
- `diskChangeNotifier` (TS, used by tsgo through `diagnosticsMayLag`) already scans the root, diffs with the last scan and sends `workspace/didChangeWatchedFiles`.
- `parseWorkspaceEdit` refuses every resource operation and merges `changes` with `documentChanges` (duplicates are dropped by a key).
- Non-file definition targets are shown as the raw URI with no line.

Checked on this machine on 2026-12-02 (jdtls 1.63.0 from brew, `openjdk@25`, the S7 Java 25 fixture copied clean):

- jdtls sends a file rename (`kind: "rename"`, after the text edits, which name the old URI) only when the client declares all three resource operations `create`, `rename` and `delete`. With only `rename` it sends text edits in `changes` alone. With all three it sends both `changes` and `documentChanges`.
- `initializationOptions.settings.java.import.generatesMetadataFilesAtProjectRoot: false` has no effect. The JVM system property `-Djava.import.generatesMetadataFilesAtProjectRoot=false`, passed as `--jvm-arg=...` to the launcher, keeps `.project`, `.classpath` and `.settings/` out of the repo; only `target/` (the Maven build output) is written.
- jdtls creates a missing `-data` folder, nested parents included.
- Two jdtls processes on one `-data` folder both reached `ServiceReady`; there is no lock.
- The brew `jdtls` is a shell wrapper that sets `JAVA_HOME` to brew's `openjdk` when unset, then runs the Python launcher `jdtls.py`, which checks Java 21+ and accepts `--jvm-arg` and `-data`.
- A scan of the log4j clone for `.java` and build files: 2619 files, about 25 ms.

## Goals / Non-Goals

**Goals:**

- Java through the existing `LanguageProvider` / `Engine` interfaces plus a few optional, language-neutral `EngineSetup` fields. No Java names in core, tool or lsp code.
- A call during the import returns fast and tells the agent exactly what to do.
- TS and Python behavior and goldens unchanged.

**Non-Goals:**

- No Oracle server, no engine fallback for Java, no private-repo run (decided, see below).
- No project JDK setting (`java.configuration.runtimes`), no Gradle or Maven settings beyond the defaults.
- No cleanup of old `-data` folders, no lock on them, no server cap (that is `server-budget`).
- No real file watcher; no change to the dependents step.

## Decisions

### 1. New optional `EngineSetup` fields (language-neutral)

```ts
/** Ready-signal strategy: ready once this notification passes the test. Also turns on the importing answer. */
readySignal?: { method: string; test(params: unknown): boolean };
/** Runs once per call before the call's open and wait: tell the server about disk changes. */
beforeCall?(input: { notify(method: string, params: unknown): void; isOpen(path: string): boolean }): Promise<void>;
/** Declare resource operations (create, rename, delete); the rename tool then applies file renames. */
fileRenames?: boolean;
/** Short label and text of a non-file URI (a library class), or undefined. */
externalSource?(uri: string, request: (method: string, params: unknown) => Promise<unknown>): Promise<{ label: string; text: string } | undefined>;
```

Alternative: one Java-shaped hook (`java?: {...}`). Rejected: the core must not know languages, and each field has a clear generic meaning that another server could use.

### 2. Ready signal and the importing answer

- New pure tracker `SignalReadiness` (`src/lsp/signal-readiness.ts`, implements `ReadinessTracker`): `signal()` makes it ready; `reset()` (restart) makes it not ready and sets `busySince`; progress, diagnostics and `noteOpen` do nothing; `waitReady(cap)` as in `Readiness`.
- `ServerReadiness.attach` registers `client.onNotification(setup.readySignal.method, ...)` (current client only) that calls the test. `choose` creates the tracker; a signal seen before `choose` is kept in a flag and applied there (per the spec; in practice `choose` runs right after `initialize`, before `ServiceReady`).
- Ready exactly at the signal, with no quiet period after it. Why: jdtls keeps starting background jobs after `ServiceReady` (the quiet rule fired at 16-33 s in S7 and S7b), and it queues requests behind its own work, so a quiet period adds delay but no correctness. Build task 3.4 checked this on mockito (cold `-data`): references sent right after the importing answer ended (`MockMaker` 36 files, `Mockito` 366 files) equal the counts 10 s later, so no delay is added.
- `ServerHandle.importing` (getter): the engine has a ready signal and the tracker is not ready. `statusInfo()` gets `importing: boolean`.
- `tool-core`: in `server(file)` and `workspaces()`, after `waitReady` returns not ready and `handle.importing` is true, throw `ImportingError(engine, elapsedMs, capMs)` (new, in `core/notes.ts` with its text). `run()` catches it and returns `{ text }` with no `isError`. `lsp_diagnostics` catches it per file (section text, not counted as an error). `workspaces()` keeps an importing server as a `WorkspaceAccess` with `importingText` set; `lsp_workspace_symbol` skips it and adds the text as a note, and throws the error when every server is importing.
- The cap is the existing `ReadinessConfig.capMs`: 30 s for Java. No new "first-call" field: every call during the import waits up to the cap, as D3 says for the repeat call.
- Engine `requestMs: 25_000` for jdtls: 30 s wait plus 25 s request stays under the 60 s client cut (same reasoning as the TS 15 s + 40 s).

### 3. Wrap `choose` (review finding from PR #28)

`ServerHandle.start`: `try { choose } catch (e) { await handle.shutdown().catch(() => {}); throw e; }`. Minimal; test with an engine setup whose `readySignal` getter throws.

### 4. Disk changes

- Move `src/providers/ts/disk-changes.ts` to `src/providers/disk-changes.ts` with options `{ watched(name): boolean; skipped: ReadonlySet<string>; maxFiles: number }`. TS passes today's values (same behavior, its tests move with it).
- Java: `.java`, `pom.xml`, `*.gradle`, `*.gradle.kts`; skipped = the provider's ignored dirs plus dot folders; `maxFiles` = 50 000 (the dependents walk limit; log4j-size repos scan in about 25 ms). At the cap it logs once and sends nothing.
- `ServerHandle.beforeCall()` runs `setup.beforeCall` with `notify` and `isOpen`, sharing an in-flight run. `tool-core` calls it right after `registry.acquire` in `server()` and `workspaces()`.
- Alternative: a recursive `fs.watch` in the runtime adapter. Rejected for now: Linux inotify limits on large trees and a new runtime API; the scan is proven with tsgo.

### 5. File renames in `lsp_rename`

- Supervisor: when `setup.fileRenames`, add `workspace.workspaceEdit: { documentChanges: true, resourceOperations: ["create", "rename", "delete"], failureHandling: "abort" }` to the capabilities of that client only. Other engines send what they send today.
- `parseWorkspaceEdit(edit, rules)` gets `rules.fileRenames`. With `documentChanges` present, `changes` is ignored. A `rename` op becomes `{ from, to }` (checks in the spec); edits on `to` are merged into `from`. `Parsed` gets `moves`.
- `writeAll`: `FileWrite` gets optional `moveTo`. Guard adds "target does not exist". The temp file goes in the target's folder; it is renamed onto the target; old paths are removed last. Rollback removes targets and restores old paths. Directory renames are not supported (a package rename stays refused).
- After the write: `handle.sync(old)` (gives `didClose`; the missing-file error is expected and ignored) and `handle.sync(new)`. The next call's disk scan tells jdtls about the delete.
- Output: one `file <old> → <new>` line per move after the file list.

### 6. Library definitions

`ServerHandle.externalSource(uri, signal)` calls the engine hook. In `lsp_definition` and `symbol_brief`, a place whose path is not a file path (today `toPlace` keeps the URI) asks it, for the shown page only; the label replaces the path and the text gives the line. jdtls: for `jdt://contents/<label>?...` it sends `java/classFileContents { uri }`; no cache (one request per shown target).

### 7. The `java` provider and `jdtls` engine

- Files `src/providers/java/{index,engine,outline}.ts`. Markers, ignored dirs, auxiliary files, name rule and import lines as in the spec. `outlineLabel` only if the fixture goldens show a wrong default label (Decision taken: start with none).
- Discovery: `GROOT_JDTLS_PATH`, then `runtime.which("jdtls")`. No hardcoded install folders.
- Start: `command` = the launcher; `args` = `["--jvm-arg=-Djava.import.generatesMetadataFilesAtProjectRoot=false", "-data", <dataDir>]`; `env.JAVA_HOME` = `GROOT_JAVA_HOME` when set (checked for `bin/java`).
- `dataDir`: `<cache>/groot-mcp/jdtls/<basename(root)>-<hash>`, hash = 64-bit FNV-1a of the root path, hex (pure code, no runtime API).
- Settings: `{ java: { configuration: { updateBuildConfiguration: "automatic" } } }` in `initializationOptions.settings` and `workspace/configuration`; `extendedClientCapabilities: { classFileContentsSupport: true }`.
- `statusDetail`: `PATH` or `override`. The jdtls version is not shown: the launcher path has no reliable version, and `serverInfo` would need a generic change for one string.
- `cli.ts` registers the provider with `GROOT_JDTLS_PATH` and `GROOT_JAVA_HOME`.

### 8. Tests and CI

- Always (fake server, fast): `SignalReadiness` unit tests; fake-server scenarios for the signal (new `Scenario.notifications` with times), the importing answer and its repeat, workspace search with one importing server, `beforeCall` order, the throwing `choose`; `parseWorkspaceEdit` and `writeAll` with moves and rollback; rename output with a file line; disk-changes with options; Java provider unit tests (discovery, missing hint, `GROOT_JAVA_HOME`, data folder, name rule).
- Real jdtls, only with `GROOT_TEST_JAVA=1`: goldens on `test/fixtures/java` (Maven, modules `core` and `app`) for every tool, the public class rename on a copy, a new file found after a disk write, the library definition, no Eclipse files in the fixture. `XDG_CACHE_HOME` points at a temp folder; `afterAll` disposes the core, and the test checks no jdtls child is left.
- CI job `java`: `actions/setup-java` (temurin 25: jdtls 1.63 bundles a `jdt.core` that requires JavaSE-25, though its launcher accepts 21), jdtls 1.63.0 tarball `jdt-language-server-1.63.0-202610191322.tar.gz` from `download.eclipse.org/jdtls/milestones/1.63.0/`, pinned by name and SHA-256, `actions/cache` for `~/.m2` keyed by the fixture poms, `GROOT_TEST_JAVA=1 bun test test/tools/java.test.ts test/providers/java.test.ts`.

### 9. Benchmark

Mockito clone pinned at the S7b commit (`spikes/README.md` gets the clone line). Two references tasks with completeness (spec `benchmark`). A warm-up loop repeats a call until the answer is not the importing text (not counted). The 3 S7b misses are checked by hand during the build: is the subproject imported (`-data` project list, jdtls log), is the file on its classpath, is it a JPMS or source-set issue. A cause groot can fix (a setting) is fixed; else the entry is a `known-miss` with the checked cause. Import-only files are reviewed as `not-a-ref` where the import is only for Javadoc or unused.

### Decided by the product owner on 2026-12-02

On the user's delegation:

1. D4 "private repo run (anonymous numbers)": not needed for this item and not blocking; the user can run it later. Not planned here.
2. D4 "re-measure Oracle's server on a repo with built modules": no. jdtls is locked; no Oracle work.
3. Wrap readiness `choose` so a throwing tracker cannot leak the server process (PR #28 review). Minimal (Decision 3).
4. First-call wait 30 s (provider setting), the importing answer as a normal, actionable answer ("repeat this call in 30 s"), the status showing importing, `ServiceReady` readiness: as written in D3.
5. Completeness: a mockito completeness task in `bench-v2`; the 3 S7b misses end as `found`, `named`, or a checked `known-miss`.

Decided by the product owner while proposing (inside the locked decisions):

6. The status tool is `groot_status` (D3 says `lsp_status`; same tool, its real name is kept).
7. Readiness is exactly the signal, with no quiet period after it; checked by a build task (Decision 2).
8. The 30 s is the existing per-provider `capMs`, used for every call during the import, not a new field.
9. No groot JDK version check: the launcher checks 21+ and its stderr reaches the agent. groot checks only that `GROOT_JAVA_HOME/bin/java` exists. No `java.configuration.runtimes`: the running JDK is the project default (enough for projects on Java ≤ that JDK).
10. groot always starts the jdtls launcher (so python3 is required), never builds the `java -jar` command itself: less code, and the launcher is how brew, the Eclipse tarball and mason ship jdtls.
11. Eclipse metadata files stay out of the repo through the launcher JVM flag; build output folders are documented in the README, not prevented.
12. File renames: declare all three resource operations (jdtls needs all three), apply only `rename` of a file, refuse create, delete and folder renames.
13. Disk events by the shared scan before each call, capped at 50 000 files; no runtime watcher.
14. Library definitions through the engine's `externalSource` hook, page only, no cache.
15. `-data` under the user cache with a readable folder name plus a hash; no cleanup and no lock in this item.
16. jdtls request timeout 25 s.
17. Real-jdtls tests are opt-in locally (`GROOT_TEST_JAVA=1`) to keep `verify` fast and the battery free; CI always runs them. Gradle is covered by the mockito benchmark, not by a CI fixture (a Gradle import downloads a distribution of more than 100 MB).
18. Java bench: two references tasks; the `Mockito` oracle is limited to the subproject with the S7b misses, because about 650 files name `Mockito` only in imports, Javadoc or strings.

Amendments by the product owner when approving the proposal (2026-12-02):

19. **Stuck import ceiling.** New optional provider setting `ReadinessConfig.importCeilingMs`, next to `capMs`; 5 minutes for Java. When the ready signal has not come `importCeilingMs` after the server started (or restarted), groot stops answering "importing": the call does not wait any more (the wait is cut so it never runs past the ceiling), sends its requests, and the answer gets one note line: `(<engine> has not finished importing after <N> min; results may be incomplete)`. `groot_status` shows `importing <N>m (stuck?)`. How it is built:
    - `ServerHandle.importingMs()` (time since start while the signal is missing) and `ServerHandle.importStuck`; `waitReady` caps its wait at `min(capMs, ceiling - elapsed)` while importing.
    - `tool-core`: after a wait that is not ready on an importing server, `ImportingError` below the ceiling; at or past it, the access gets `importStuck` (the note) and the core appends the note to the tool's answer once per call, so no tool formatter changes.
    - `lsp_rename` treats a stuck import like a warming server: it writes nothing (an incomplete rename breaks code) and says so with the note; `dryRun=true` works.
    - Fake-server tests: a call past the ceiling sends its request and has the note; a call that starts just before the ceiling waits only up to it; the status line.
20. **Disk scan cost** (measured in task 3.5: p50 98 ms on a synthetic tree of 36 000 `.java` and 12 000 other files, 91-95 ms on 49 500 `.java`, so the 2 s skip was added as `DiskChangeOptions.minIntervalMs`). Task 3.5 measures the per-call scan on a large Java repo (the mockito clone, and a synthetic tree of about 50 000 files when no bigger clone is at hand). If one scan there costs more than about 100 ms, the shared scan is skipped when the last scan for that root was less than 2 s ago. Nothing more elaborate (no watcher, no cache across roots).

## Risks / Trade-offs

- [jdtls never sends `ServiceReady` (a broken build)] → Calls answer "importing" for up to 5 minutes (the import ceiling, Decision 19); after that they send their requests with a "may be incomplete" note, and `groot_status` shows `(stuck?)`. S7b showed that a Gradle model error still ends with `ServiceReady`. A restart (crash) resets it.
- [A build-file change re-imports after ready; requests queue meanwhile] → The tracker stays ready; a queued request is bounded by the 25 s request timeout, whose error says to retry.
- [Two groot processes on one root share one `-data` folder, with no lock (checked)] → Accepted: S5 sampling found no duplicate servers per root. Revisit with the daemon (v0.5) or `server-budget`.
- [Disk scan cost on very large repos, about 10 ms per 1000 files per call] → Measured on mockito and a large tree in the build (task 3.5); the 50 000 cap bounds it, and a scan over about 100 ms there turns on the 2 s skip (Decision 20).
- [Workspace root below the build root (opened in a module folder)] → jdtls may import nothing (S7 check 8). Documented in the README; not detected.
- [`-data` folders grow, 250-400 MB per root] → The README names the folder; `groot_status` is unchanged. Cleanup is later work.
- [jdtls writes `target/`, `bin/`, `.gradle/`, `build/` into the repo] → Usually ignored by the repo's own `.gitignore`; the README says so.
- [jdtls `bin/` output folder for Gradle projects is often not in `.gitignore`] → README note; no change to the project's files.
- [CI download of jdtls from eclipse.org fails] → Pinned version, cached tarball; the job can be re-run.

## Migration Plan

Additive. TS and Python keep their behavior and goldens (the moved disk-changes module keeps its TS values). Rollback = revert the PR. New env vars: `GROOT_JDTLS_PATH`, `GROOT_JAVA_HOME`, `GROOT_TEST_JAVA` (tests only).
