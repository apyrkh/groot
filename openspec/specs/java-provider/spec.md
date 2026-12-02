# java-provider Specification

## Purpose
The `java` language provider serves Java files through jdtls, found through an env var or PATH and never bundled, so every groot tool works on Maven and Gradle projects with no language code in the core.

## Requirements

### Requirement: Java files
The `java` provider SHALL claim `.java` with language id `java` and treat a workspace as one project (a constant project key), because one jdtls imports every module of the root. It SHALL use `pom.xml`, `build.gradle`, `build.gradle.kts`, `settings.gradle` and `settings.gradle.kts` as root and project markers, and ignore `.git`, `.gradle` and `node_modules`, and `target`, `build`, `bin` and `out` only when a build file (`pom.xml`, `build.gradle(.kts)`, `settings.gradle(.kts)`) or a `src` folder sits beside them (a Gradle subproject set up from the root has `src` and no build file; a package named `build` is source because its parent has no `src`). `module-info.java` and `package-info.java` SHALL be auxiliary files (never the anchor of a workspace-wide call when another file exists). The server root SHALL be the registry's root, as for other providers.

#### Scenario: Routing with the other providers
- **WHEN** the TS, Python and Java providers are registered
- **THEN** `A.java` goes to `java`, and an unknown extension lists every supported one, `.java` included

#### Scenario: No dependents step
- **WHEN** references are asked in a Maven root with two modules and only one file is open
- **THEN** no other file is opened, and uses in the other module are listed

### Requirement: Server discovery
The provider SHALL find the jdtls launcher through `GROOT_JDTLS_PATH`, then `jdtls` on PATH. It SHALL NOT bundle one. When `GROOT_JDTLS_PATH` is set and does not exist, the error SHALL name it. When none is found, the error SHALL be one line that names the places checked and says how to install jdtls (`brew install jdtls`, or a release from `download.eclipse.org/jdtls`) and that it needs a JDK 25+ (21+ for older jdtls releases) and python3.

#### Scenario: Missing
- **WHEN** no jdtls is found
- **THEN** the tool error is one line with the install hint

#### Scenario: Override
- **WHEN** `GROOT_JDTLS_PATH` points at a launcher
- **THEN** that launcher is started and `groot_status` shows `jdtls · override`

### Requirement: JDK
The server SHALL run on the JDK of `GROOT_JAVA_HOME` when it is set (passed to the launcher as `JAVA_HOME`), else on the environment's `JAVA_HOME` or the launcher's default. When `GROOT_JAVA_HOME` has no `bin/java`, the start SHALL fail with a one-line error that names the path. groot SHALL NOT check the JDK version itself; the launcher's own check (21+) and its stderr lines reach the agent through the start failure.

#### Scenario: Bad JDK path
- **WHEN** `GROOT_JAVA_HOME` is a folder without `bin/java`
- **THEN** the tool error names the folder and no process is left

### Requirement: Workspace data folder
The server SHALL get a `-data` folder per root, outside the repo: `<cache>/groot-mcp/jdtls/<root folder name>-<hash of the root path>`, where `<cache>` is `$XDG_CACHE_HOME` when set, else `~/Library/Caches` on macOS, else `~/.cache`. The same root SHALL get the same folder on every start, so a restart reuses the import. The launcher SHALL get the JVM flag that keeps `.project`, `.classpath` and `.settings/` in that folder, not in the repo.

#### Scenario: Warm restart
- **WHEN** the server of a root is shut down and started again
- **THEN** it gets the same `-data` folder

#### Scenario: No Eclipse files in the repo
- **WHEN** jdtls imports the Maven fixture
- **THEN** no `.project`, `.classpath` or `.settings/` appears in the fixture

### Requirement: Engine settings
The engine SHALL send the same settings in `initializationOptions.settings` and in `workspace/configuration` answers, with `java.configuration.updateBuildConfiguration: automatic` (a build file change re-imports with no prompt). It SHALL declare `extendedClientCapabilities.classFileContentsSupport`. It SHALL use the ready-signal strategy on `language/status` with type `ServiceReady`, a readiness cap of 30 s, an import ceiling of 5 minutes, and a request timeout of 25 s (cap plus request stay under the 60 s cut of many MCP clients).

#### Scenario: Ready on ServiceReady
- **WHEN** jdtls sends progress and `language/status` messages and then `ServiceReady`
- **THEN** the server counts as ready at `ServiceReady`, not before

### Requirement: File events
Before each call the engine SHALL send `workspace/didChangeWatchedFiles` for `.java` files and build files (`pom.xml`, `*.gradle`, `*.gradle.kts`) created, changed or deleted on disk since the last call, found by comparing a scan of the root with the last scan. Open documents and the provider's ignored folders SHALL be skipped. The scan SHALL stop at 50 000 files; past that, no events are sent, the log says so once, and each answer gets a note that file changes are not tracked for the root. Because one scan of a large tree costs about 100 ms (measured in the build), the scan SHALL be skipped when the last scan of the same root was less than 2 s ago. jdtls applies file events in a background job, so a call right after an event may still miss the change; a later call sees it.

#### Scenario: New file on disk
- **WHEN** a new class that uses a symbol is written to disk after the server started, and references are asked
- **THEN** the new file is listed

### Requirement: Tools on Java
`lsp_definition` (all kinds), `lsp_references`, `lsp_hover`, `lsp_rename`, `lsp_diagnostics`, `outline`, `symbol_brief` and `lsp_workspace_symbol` SHALL work on a Java workspace, with goldens on the Java fixture. A new name SHALL be a Java identifier and not a reserved keyword, `true`, `false`, `null` or `_`. `import` and `package` lines SHALL count as import lines for `symbol_brief`. Java code SHALL live only in the provider.

#### Scenario: Cross-module references
- **WHEN** references are asked for an interface of one module that another module implements and uses
- **THEN** the uses in both modules are listed

#### Scenario: Public class rename
- **WHEN** `lsp_rename` renames a public class `Base` to `Root`
- **THEN** every use is edited and `Base.java` is moved to `Root.java`

#### Scenario: Library definition
- **WHEN** `lsp_definition` is asked for `List` in a fixture file
- **THEN** the target is shown as `java.base/java.util/List.class:<line>:<col>` (or `List.java` when the JDK has its sources) with the source line of the declaration

#### Scenario: Bad name
- **WHEN** a rename asks for `class` or `2x`
- **THEN** the call fails with the reason and nothing is written

### Requirement: Java fixture and CI
The repo SHALL have a small Maven fixture with two modules (an interface, its implementations, a public base class, cross-module uses and a JDK type use). Tests that start real jdtls SHALL run when `GROOT_TEST_JAVA=1` is set, so `bun run verify` stays fast without it, and SHALL stop every JVM they start. CI SHALL run them in a job with JDK 25 and a pinned jdtls release.

#### Scenario: Local verify
- **WHEN** `bun run verify` runs without `GROOT_TEST_JAVA`
- **THEN** no JVM starts and the Java tests are skipped

#### Scenario: CI
- **WHEN** a pull request is opened
- **THEN** the Java job runs the Java goldens with jdtls and passes
