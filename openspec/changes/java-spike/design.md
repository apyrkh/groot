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
(filled during apply)

## Risks / Trade-offs

- [Oracle server may not run headless over stdio] -> record why, measure jdtls only.
- [Java import is slow on first run (dependency download)] -> report first run and warm run separately.
- [Results for macOS arm64 only] -> noted in C3.
- [Private data in results] -> redacting writer, diff scan before any push.

## Results
(filled during apply)
