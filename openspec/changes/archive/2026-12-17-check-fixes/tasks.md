# Tasks

## 1. check

- [x] 1.1 No file limit; sync and check in batches that fit the open-file limit, with a margin of 2. Verify: "Too many files", "No files", "Many files" tests.
- [x] 1.2 One readiness wait per server and batch. Verify: the diagnostics tests pass on both engines.
- [x] 1.3 The importers note, and the instructions line `errors and warnings after an edit, not of importers`. Verify: goldens and the instructions test.

## 2. Output fixes

- [x] 2.1 `def --no-body`: ` (lines a-b)` and the signature. Verify: goldens for a multi-line, a one-line, a cut and a no-symbol target.
- [x] 2.2 `grep`: a one-line top-level TS/JS symbol under `top level`. Verify: goldens for the two scenarios.

## 3. Release

- [x] 3.1 Version 0.13.0, release notes; `bun run verify` is green.
