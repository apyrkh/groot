## Why

D3 item 4: a third `LanguageProvider`, for Java, on jdtls (the user's choice on 2026-11-30, as spike S7 recommends). The spikes S7 (Maven, log4j) and S7b (Gradle, mockito) showed that jdtls gives complete answers, but it behaves unlike the TS and Python servers: it imports the build for 5-130 s, holds requests until then, needs a `-data` folder, needs file events from the client, and adds a file rename to a class rename. The `server-handle-split` item made room for this.

Done when (D3): the rule list of item 4 holds, and `bench-v2` has a mockito completeness task in which the 3 known S7b misses are `found`, `named`, or a `known-miss` with a checked cause.

## What Changes

- New provider `java` (`.java`) with one engine, `jdtls`. Not bundled: found through `GROOT_JDTLS_PATH`, then PATH; a missing server gives a one-line install hint. `GROOT_JAVA_HOME` sets the JDK that runs it (21+, checked by the jdtls launcher); else `JAVA_HOME` as is.
- The server root is the registry's root, as for TS and Python. Maven and Gradle builds are supported. One server imports all modules, so there is no "open dependents" step (S7 check 9).
- `-data` in the user cache (`$XDG_CACHE_HOME`, else `~/Library/Caches` on macOS, else `~/.cache`), under `groot-mcp/jdtls/<folder name>-<hash of root>`. A kept folder cuts the start from 13 s to 2-3 s.
- jdtls keeps `.project`, `.classpath` and `.settings/` out of the repo (a launcher JVM flag, checked on 2026-12-02). Build output (`target/`, `bin/`, `.gradle/`, `build/`) is still written; the README says so.
- New readiness strategy "ready signal" (generic, engine-chosen): ready when a named server notification arrives (jdtls: `language/status` with `ServiceReady`). Progress and diagnostics do not count.
- **Importing answer** for engines with a ready signal: each call waits for readiness up to the provider's cap (30 s for Java). If the signal has not come, the tool sends nothing to the server and returns a normal answer (not an error): the import is running, how long so far, and "repeat this call in 30 s". `groot_status` shows `importing <N>s`. After an import ceiling (5 minutes for Java, a provider setting) calls stop answering "importing": they send their requests and add a "results may be incomplete" note, and the status shows `(stuck?)`.
- File events: before each call, an engine may tell the server about disk changes. jdtls gets `workspace/didChangeWatchedFiles` for `.java` and build files, from a scan that compares with the last one (the tsgo scan, made shared).
- Rename with a file rename: an engine may ask for resource operations. A rename whose edit renames a file (a public class) now moves the file, all-or-nothing with the text edits. Create and delete operations stay refused.
- Library definitions: an engine may read a non-file URI. For jdtls, `lsp_definition` and `symbol_brief` show a short label (for example `java.base/java.util/List.class`) and the source line, from `java/classFileContents`.
- Fix from the PR #28 review: if the readiness setup throws after the server started, the start fails and the server process is shut down, not leaked.
- Tests: fake-server tests for each new generic part; Java goldens on a new Maven fixture with real jdtls, opt-in locally (`GROOT_TEST_JAVA=1`) and on in a new CI job.
- Benchmark: mockito tasks (Gradle, pinned commit) with completeness checks for `MockMaker` and `Mockito`.

## Capabilities

### New Capabilities

- `java-provider`: files, root and build support, discovery, JDK, `-data`, settings, ready signal, file events, rename and library hooks, outline and name rules, the Java fixture and CI job.

### Modified Capabilities

- `lsp-lifecycle`: readiness gets the ready-signal strategy and a per-provider cap; new requirements for the importing answer, disk changes before a call, and the cleanup when the readiness setup fails.
- `rename`: a file rename from the server is applied with the text edits; `documentChanges` wins over `changes`; the output names the moved file.
- `read-tools`: a definition in a library (non-file URI) is shown with the engine's label and source line.
- `server-status`: new state `importing <N>s`.
- `benchmark`: Java tasks on mockito.
- `project-tooling`: CI runs the Java tests with jdtls.

## Impact

- Code: `src/providers/java/*` (new), `src/providers/disk-changes.ts` (moved from `ts/`, with options), `src/providers/types.ts` (new optional `EngineSetup` fields), `src/lsp/signal-readiness.ts` (new), `src/lsp/server-readiness.ts`, `src/lsp/server-supervisor.ts` (per-engine client capability), `src/lsp/server-handle.ts`, `src/core/tool-core.ts`, `src/core/notes.ts`, `src/core/status.ts`, `src/core/workspace-edit.ts`, `src/core/write-files.ts`, `src/tools/{rename,definition,symbol-brief,diagnostics,workspace-symbol}.ts`, formatters, `src/cli.ts`, `src/guide.ts`.
- Tests and CI: fake-server tests, `test/fixtures/java`, Java goldens, `.github/workflows/ci.yml` (new `java` job: JDK 21, pinned jdtls 1.63.0, cached `~/.m2`).
- Bench and docs: `bench/tokens.ts`, `bench/completeness-notes.json`, `docs/BENCHMARKS.md`, `spikes/README.md` (mockito clone), `README.md`, `skills/groot/SKILL.md` (generated), `docs/project-context.md` (D3/D4 status).
- Dependencies: none added to the package. Users install jdtls, a JDK 21+ and python3 (the jdtls launcher is a Python script). No locked decision changes; no tool schema changes.
