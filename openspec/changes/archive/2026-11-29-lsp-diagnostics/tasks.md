## 1. Diagnostics cache and wait

- [x] 1.1 `src/lsp/diagnostics.ts`: cache with versions, `wait` (fresh version, quiet period, cap, abort) on an injected clock; verify with fake-clock unit tests (stale publish ignored, version-less publish, quiet restart, timeout, drop on close)
- [x] 1.2 `ServerHandle`: feed the cache from `publishDiagnostics`, clear on close and restart, expose `diagnostics(path)` with pull when supported; verify with the fake LSP server (push, pull, no version)

## 2. Formatter and tool

- [x] 2.1 Pure formatter (header counts, lines, clean, severity filter, 50 cap, notes); verify goldens
- [x] 2.2 Shared `file` arg spec; `lsp_diagnostics` tool (sync all, wait in parallel, per-file errors); verify with the fake LSP server
- [x] 2.3 Wire into `src/tools/index.ts` and `src/cli.ts`; update e2e and stdout-purity tests for four tools

## 3. Real engine

- [x] 3.1 Golden tests on both fixtures: clean, errors, warnings, several files, truncation with counts, file not found, edit on disk then same-call fresh result, fix on disk then clean, burst of edits
- [x] 3.2 Measure warm latency; check the dependency-edit case; record in design.md
- [x] 3.3 MCP e2e lists 4 tools and calls `lsp_diagnostics` under Bun and Node

## 4. Wrap-up

- [x] 4.1 `bun run check` passes; no leftover tsserver processes; `npm pack --dry-run` unchanged
