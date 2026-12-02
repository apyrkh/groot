## 1. Generic readiness, importing answer, disk step

- [x] 1.1 Wrap `ready.choose` in `ServerHandle.start`: on a throw, shut the server down and rethrow. Verify: a fake-server test whose engine setup has a throwing `readySignal` getter; start rejects and the fake process has exited.
- [x] 1.2 `src/lsp/signal-readiness.ts` (`SignalReadiness`) with unit tests on the fake clock: ready at the signal, progress/diagnostics/open ignored, `reset` makes it not ready, wait cap.
- [x] 1.3 `EngineSetup.readySignal`; `ServerReadiness.attach` registers the notification (current client only), `choose` picks the tracker and applies an early signal. Fake server: new `Scenario.notifications` (method, params, ms). Verify: fake-server tests for "Ready signal" and "Ready signal after a restart" (spec `lsp-lifecycle`).
- [x] 1.4 `ServerHandle.importing`, `statusInfo().importing`; core status state `importing` and `groot_status` text `importing <N>s`. Verify: status formatter test and a fake-server status test (spec `server-status`, "Importing server").
- [x] 1.5 `ImportingError` and its text in `core/notes.ts`; `tool-core` throws it in `server()` and `workspaces()` and returns it as a normal answer; `lsp_diagnostics` per-file handling; `lsp_workspace_symbol` note. Verify: fake-server tests for "First call during import" (no request reached the server), "Repeat call", and "Workspace search with one importing server"; the architecture test still finds no language names.
- [x] 1.5b Import ceiling (design Decision 19): `ReadinessConfig.importCeilingMs`; `ServerHandle.importingMs()` and `importStuck`; the wait is cut at the ceiling while importing; `tool-core` gives the stuck note instead of `ImportingError` at or past the ceiling and appends it once to the answer; `lsp_rename` refuses the write with the note (dry run works); status `importing <M>m (stuck?)`. Verify: fake-server tests "Call near the ceiling" and "Stuck import" (request reached the server, note present), a stuck rename writes nothing, and the status formatter test.
- [x] 1.6 Move `disk-changes.ts` to `src/providers/` with options; TS passes today's values. `EngineSetup.beforeCall`, `ServerHandle.beforeCall()` (shared in-flight run), called by `tool-core` after `acquire`. Verify: moved disk-changes tests pass unchanged in meaning, plus a fake-server test that the step's notification arrives before the `didOpen` of the call's file.

## 2. Rename file moves and library definitions

- [x] 2.1 `EngineSetup.fileRenames`; the supervisor adds `workspaceEdit` with the three resource operations for that engine only. Verify: fake-server test reads the client capabilities with and without the flag.
- [x] 2.2 `parseWorkspaceEdit`: `documentChanges` wins over `changes`; accept a file `rename` under `rules.fileRenames` with the spec checks; edits on the new path merge into the old one. Verify: unit tests for accepted move, target exists, outside root, create/delete refused, move without the flag refused, both edit orders.
- [x] 2.3 `writeAll` with `moveTo`: target-exists guard, temp in the target folder, old paths removed last, rollback. Verify: unit tests for a move, a move with a later failure (old content back, no target, no temp), BOM and CRLF kept.
- [x] 2.4 `lsp_rename`: pass moves through, sync old and new paths after the write, the `file <old> → <new>` line (also in dry run). Verify: rename formatter test and a fake-server rename test with a file move.
- [x] 2.5 `EngineSetup.externalSource`, `ServerHandle.externalSource`; `lsp_definition` and `symbol_brief` use it for non-file targets on the shown page. Verify: fake-server test with a non-file URI and the hook (label and line), and without the hook (URI as now).

## 3. Java provider

- [x] 3.1 `src/providers/java/` (index, engine, outline helpers): markers, ignored dirs, auxiliary files, `projectKey` constant, name rule, import lines, discovery (`GROOT_JDTLS_PATH`, PATH), missing-server hint, `GROOT_JAVA_HOME` check, data folder (FNV-1a hash), launcher args with the metadata JVM flag, settings, `readySignal`, `beforeCall` (shared scan with Java options), `fileRenames`, `externalSource` (`java/classFileContents`), `requestMs` 25 s, `capMs` 30 s. Verify: `test/providers/java.test.ts` unit tests (no JVM): discovery order, hint text, bad `GROOT_JAVA_HOME`, data folder path for each cache rule, name rule, jdt URI label.
- [x] 3.2 `cli.ts` registers the provider with the two env vars; `src/guide.ts` skill description names Java; regenerate `skills/groot/SKILL.md` (`bun run gen:skill`). Verify: routing test (`A.java` to `java`, unknown extension lists `.java`); schema token test unchanged.
- [x] 3.3 Clone mockito at the S7b commit into `spikes/.cache/mockito` and add the line to `spikes/README.md`. Verify: `git -C spikes/.cache/mockito rev-parse HEAD` prints `32938e6e79f1a650fff2ffe099a10b2c5cd7aee8`.
- [x] 3.4 Check the "ready exactly at the signal" choice on mockito (cold `-data`): references of `MockMaker` and `Mockito` sent by groot right after the importing answer ends equal the counts after a 10 s pause. If they differ, add the smallest fixed delay after the signal that makes them equal and record it in `design.md`. Stop every JVM afterwards (`pgrep java`).
- [x] 3.5 Measure the per-call disk scan on mockito, log4j and a large Java tree (a big clone if one is at hand, else about 50 000 synthetic files in a temp folder), p50 of 10 calls. If one scan of the large tree costs more than about 100 ms, skip the scan when the last scan of that root was less than 2 s ago (design Decision 20), with a fake-clock unit test. Verify: numbers written in `docs/BENCHMARKS.md`, with whether the skip was added.

## 4. Fixture, goldens, CI

- [x] 4.1 `test/fixtures/java`: Maven parent with modules `core` (interface `Shape`, public class `Base`) and `app` (implementations, cross-module uses, a `List` use); `.gitignore` for `target/`. Verify: jdtls imports both modules in the Java tests (4.2), with no Maven install needed.
- [x] 4.2 `test/tools/java.test.ts` (runs only with `GROOT_TEST_JAVA=1`): goldens for every tool, the public class rename on a copy (file moved, uses edited), a new file found after a disk write, the library definition, no `.project`/`.classpath`/`.settings` in the fixture, temp `XDG_CACHE_HOME`, dispose in `afterAll` and assert no jdtls child is left. Verify: `GROOT_TEST_JAVA=1 bun test test/tools/java.test.ts` passes locally; `pgrep java` is empty after it.
- [ ] 4.3 CI job `java` (temurin 21, jdtls 1.63.0 tarball from eclipse.org via `latest.txt`, `~/.m2` cache, `GROOT_TEST_JAVA=1`). Verify: the job is green on the PR. (Job added in the build; not run yet: there is no PR. Check it at ship.)
- [x] 4.4 `bun run verify` without `GROOT_TEST_JAVA` starts no JVM. Verify: run it and check `pgrep java` during and after.

## 5. Benchmark and completeness

- [x] 5.1 Java tasks in `bench/tokens.ts`: warm-up loop until not importing (not counted), `MockMaker` references (whole repo), `Mockito` references (oracle limited to `mockito-integration-tests/junit-jupiter-parallel-tests`), skip when the clone or jdtls is missing, SHA check, new summary key. Verify: `bun bench/tokens.ts` runs them; tasks 1-30 tokens unchanged.
- [x] 5.2 Check the cause of each of the 3 S7b misses (subproject imported? file on the classpath? JPMS or source-set issue?) from the `-data` project list and the jdtls log. Fix a cause that a groot setting can fix; else add a `known-miss` entry with the checked cause. Review the other `rg`-only files as `not-a-ref` with reasons. Verify: `bun bench/tokens.ts` exits 0 and none of the 3 files is `unexplained`.
- [x] 5.3 `docs/BENCHMARKS.md`: the Java tasks, their completeness result, the first-import note. Verify: the numbers match `bench/results/tokens.json`.

## 6. Docs and wrap-up

- [ ] 6.1 README: Java section (install jdtls, JDK 21+, python3, `GROOT_JDTLS_PATH`, `GROOT_JAVA_HOME`, the importing answer, the `-data` folder and its size, build folders jdtls writes, open the repo at the build root). Keep it short (link to docs for detail).
- [ ] 6.2 `docs/project-context.md`: D3 item 4 status, D4 Java questions marked decided (no private run needed now, no Oracle re-run). Verify: no other part changed.
- [ ] 6.3 `bun run verify` passes; `GROOT_TEST_JAVA=1` Java tests pass; no leftover JVM, Gradle or jdtls process (`pgrep java` empty).
