## 1. Baseline

- [x] 1.1 On the branch, before any code change, run `bun run verify` and save the test count (pass/skip/fail); verify it is green, so later runs compare against it
  - Baseline: 651 pass, 0 skip, 0 fail (2063 expect calls, 53 files)

## 2. Supervisor

- [x] 2.1 Create `src/lsp/server-supervisor.ts` with `ServerState`, `SupervisorTimeouts`, `engineName`, `SupervisorHooks` and `ServerSupervisor`; move the supervisor part (design.md Context) into it line by line, with the `attach`, `reset` and `restarted` hooks at the places in design.md Decision 3; verify `bun check` passes
- [x] 2.2 In `server-handle.ts`, build the supervisor and delegate `start`, `request`, `notify`, `shutdown`, `usable`, `lastStderr` and the getters (`engineId`, `pid`, `status`, `failureMessage`, `launchedAt`, `failureReported`, `caps`); `HandleTimeouts` extends `SupervisorTimeouts`; verify `bun test test/lsp/server-handle.test.ts` passes with no test edits

## 3. Readiness

- [x] 3.1 Create `src/lsp/server-readiness.ts` with `ServerReadiness`; move `chooseReadiness`, `afterOpen`, `PULL_RETRIES`, the `$/progress` handler and the `waitReady` abort wrapper; the facade's `readiness` becomes a getter for `tracker`; verify the "readiness over the handle", "request progress", "statusInfo", "pull-diagnostics readiness strategy" and "crash and restart" tests pass with no edits

## 4. Diagnostics

- [ ] 4.1 Create `src/lsp/server-diagnostics.ts` with `DiagnosticsTimeouts` and `ServerDiagnostics`; move the `DiagnosticsCache` instance, `diagnostics()` (as `read`), `settle`, `sleep`, `SETTLE_ROUNDS` and the `publishDiagnostics` handler; `HandleTimeouts` also extends `DiagnosticsTimeouts`; verify `bun test test/lsp/diagnostics.test.ts test/lsp/server-handle.test.ts test/tools/diagnostics.test.ts` passes with no edits

## 5. Clean-up and checks

- [ ] 5.1 Check that `server-handle.ts` keeps only the facade part (design.md Decision 1), that no sub-module imports `server-handle.ts`, and that no file in `src/core/` or `src/tools/` changed; verify with `git diff --stat main -- src/core src/tools` (empty) and `rg "server-handle" src/lsp`
- [ ] 5.2 Run `bun run verify`; verify it is green with the same test count as task 1.1 and `git diff --stat main -- test` is empty
- [ ] 5.3 Stop any LSP or other processes left by the test runs
