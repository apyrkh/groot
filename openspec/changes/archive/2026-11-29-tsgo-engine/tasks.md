## Review status

- Flake (fixed): `tsgo.test.ts` "dependency never opened" got a stale clean answer at run 15 of 15. Cause: the fixed 250 ms settle; tsgo's watcher was later, two stale answers matched. Fix: send disk edits as `workspace/didChangeWatchedFiles` before the pull (capped root scan). After: 70/70 single runs and 15/15 runs under parallel load green.
- Ref counts (kept, documented): raw `tsc --lsp --stdio` leaves out import specifiers with `includeDeclaration: false`; not groot. Rename goldens byte-equal to ts-ls.
- Diagnostics wait (fixed): warm p50 0.3 ms (was 253 ms); 250 ms settle only over the 5000-file scan cap, tsgo only.
- Fallback (checked + fixed): init timeout 30 s kept; one warning line; failed process killed; readiness/diag/stderr state reset. Native tsgo binary started directly (no orphan on old Node).
- Checks: `bun run check` green 3x, full `bun test` 2x more, smoke green, Node e2e/harness green, privacy scan clean.
- Next: archive (sync specs), PR, CI, merge.

## 1. Interfaces and lifecycle

- [x] 1.1 `LanguageProvider.engines(ctx)` replaces `engine()`; `EngineSetup.readiness?: "pull-diagnostics"`; update the fake provider and test providers; `bun run typecheck` passes
- [x] 1.2 `ReadinessTracker` interface in `src/lsp/readiness.ts` (no behaviour change) and `PullReadiness` in `src/lsp/pull-readiness.ts`; unit tests with the fake clock (ready on answer, busy on new pull, reset drops old tokens, cap) pass
- [x] 1.3 `ServerHandle`: engine list with fallback (one warning line, quiet exit while a fallback is left), engine kept for status and restart, tracker chosen after `initialize`, pull per opened document; `onEngine` dep; fake-server tests for pull readiness, dependents, fallback, no fallback left pass
- [x] 1.4 Standard pull settles when the engine gives `diagnosticsMayLag`; a fake-server diagnostics test shows a second pull and an unchanged single pull without it
- [x] 1.5 Registry and tool-core use the engine name from `onEngine` for a starting line; the formatter leaves out an empty engine; existing status goldens unchanged
- [x] 1.6 `shutdown`/`exit` without `params`: an `LspClient` wire test and a fake-server check pass

## 2. TS provider

- [x] 2.1 tsgo engine in `src/providers/ts/engines.ts` (binary resolution, status detail, readiness, settle, no settings); provider choice per root in `index.ts`; TS 7 line at info in `typescript.ts`; provider unit tests for the choice, resolution and detail pass
- [x] 2.2 `copyFixture(name, { ts7: true })` links the repo's `typescript@7`; a fixture test checks it

## 3. Real tsgo

- [x] 3.1 Real-engine tests on the TS 7 fixtures: readiness under 5 s, definition, monorepo dependents + references, restart after SIGKILL, dispose leaves no process
- [x] 3.2 Tool tests with `tsgo-*` goldens: definition, hover, references (single and monorepo), diagnostics (clean, errors, edit, never-opened dependency), rename (dry run and applied, single and monorepo); ts-ls goldens unchanged
- [x] 3.3 Status line with tsgo (`tsgo · TS 7.x.y (workspace) · ready`) and a broken tsgo → ts-ls with exactly one warning line
- [x] 3.4 e2e on Bun and Node: tools on the TS 7 single fixture and `groot_status` shows `tsgo`

## 4. Docs and checks

- [x] 4.1 README: one Configuration line for `tsgo` (stays about 60–80 lines); guide unchanged (no tool behaviour change)
- [x] 4.2 `bun run check` and `bash bench/smoke-install.sh` pass; privacy scan of the diff is clean
