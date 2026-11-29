## Context

- Method: S1/S4 (see archived `tsgo-spike`). Harness: `spikes/lib/lsp.ts` (client, process-tree RSS), `spikes/lib/engines.ts`, shipped `Readiness` and `parseCapabilities` imported from `src/`.
- Servers: jdtls (brew), Oracle Java server (NetBeans-based, from the oracle/javavscode release vsix, in `spikes/.cache/`), run on JDK 25 (`openjdk@25` through JAVA_HOME).
- groot's readiness cap is 15 s. Java import (Maven/Gradle) may be slower; that is a result.

## Goals / Non-Goals

**Goals:**
- Numbers per server: cold start (including project import), readiness signal, RSS, capabilities, correctness, Java 25 support, needs (`-data`, JDK, dependency download).
- A recommended default engine and a `java-provider` scope rule.
- A script the user can run on a private repo with anonymous output.

**Non-Goals:**
- No `src/` code, no provider, no README change, no change of locked decisions.

## Decisions

- One script `spikes/s7-java.ts <jdtls|oracle|all> --repo <path> [--sym file:line:col ...] [--anon] [--runs N]`. Without `--sym`, symbols are picked automatically (a public interface with implementations, a method used across modules).
- Ground truth for the public repo: text search with `rg` on word boundaries plus a manual check of samples; no Java compiler API ground truth.
- Anonymous mode prints and saves only counts, times and MB.
- Java 25 fixture: `spikes/fixtures/java25/` (final JDK 25 features only), checked by diagnostics count and `javac` as reference.

### Decisions without the user
- The JDK for both servers and the project is `openjdk@25` through `JAVA_HOME` (`S7_JAVA_HOME`); no symlink, no sudo. The brew `jdtls` formula also installed the newest `openjdk`; it is not used.
- Oracle's vsix has no file on its GitHub releases, so it was taken from Open VSX (`Oracle.oracle-java` 27.0.1) and unzipped into `spikes/.cache/oracle-java/x`.
- Test repo: apache/logging-log4j2 `rel/2.26.1` (commit `dd0f9d255e24e6bcc13bd2641407a409c0524803`), 36 Maven modules. It does not target Java 25 (it builds for 17+), but it has real cross-module references and interface implementations; Java 25 is covered by the fixture.
- Ground truth is text search, not a compiler: "loose" (every line with the word) for misses, "strict" (code lines only) for extras. Misses were hand-checked on a sample (all prose, comments or strings). The method symbol has a noisy truth and is not used for a verdict.
- Each measured run starts with a new data folder (cold) and a warm `~/.m2`; one extra warm run keeps the folder. The very first jdtls run on the repo (empty plugin cache) is kept apart in `s7-log4j-jdtls-first-run.json`.
- Quiet rule, caps and the cold-start poll follow S4 (shipped `Readiness`, 500 ms, 15 s). The extras script uses a 300 s cap to see when the rule would fire.
- Hover on `List` was added next to the definition check because jdtls answers the definition empty.

## Results

Full numbers and the recommendation are in `docs/project-context.md` C3 "Spike S7. Java language server". Short form:

- Versions: jdtls 1.63.0, Oracle Java Platform Support 27.0.1, openjdk 25.0.5.1, macOS arm64 (M3 Pro, 18 GB), Bun 1.4.4.
- Repo: apache/logging-log4j2 `rel/2.26.1`, commit `dd0f9d255e24e6bcc13bd2641407a409c0524803`.
- Cold start (median of 3, with the Maven import): jdtls 13.2 s (first ever run 62.9 s), Oracle 69.4 s. Warm: jdtls 2.7 s, Oracle 5.0 s.
- RSS after all queries: jdtls 1787 MB, Oracle 1259 MB.
- jdtls: references in 55/57 files (the 2 misses are prose), 9/9 modules, implementation 14/14, rename 56 edits in 9 modules. Oracle: 17/57 files, 2/9 modules, implementation 11/14; its readiness rule fires early (4.5 s) with empty answers.
- Readiness: jdtls `language/status` `ServiceReady` is the real signal; the quiet rule does not fire early on jdtls (it fires late). Oracle has no status messages; "Indexing completed." comes at about 69 s.
- Java 25 fixture: both servers clean (0 false errors). jdtls `definition` of a type from `import module java.base` is empty (hover works).
- The 9 provider-interface checks are answered in C3: file watching is stale on jdtls without `didChangeWatchedFiles`; `jdt://` needs `classFileContentsSupport`; file rename needs `resourceOperations`; the root must be at or above the pom; opening dependents is not needed; no `workspace/applyEdit` was sent.
- Recommendation: jdtls as the default engine; Oracle not in the first `java-provider`. The decision is the user's.
- Review note: the committed `s7-extras-timeline.json` was measured while `timeline()` sent `didOpen` twice for the first file (fixed after review, not re-run). The readiness numbers from `s7-java.ts` (`s7-log4j.json`) have no double open and agree with it.

## Risks / Trade-offs

- [Oracle server may not run headless over stdio] -> record why, measure jdtls only.
- [Java import is slow on first run (dependency download)] -> report first run and warm run separately.
- [Results for macOS arm64 only] -> noted in C3.
- [Private data in results] -> redacting writer, diff scan before any push.

