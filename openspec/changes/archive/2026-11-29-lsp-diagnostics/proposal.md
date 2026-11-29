## Why

The three read tools exist, but an agent cannot ask "does my edit compile?". Build-order item 6 adds `lsp_diagnostics`. Its key promise: a file edited on disk gets fresh diagnostics in the same call, never a cached answer for an older version.

## What Changes

- New tool `lsp_diagnostics` with `files` (1..20) and `severity` (`error` | `warning` default | `all`).
- A per-server diagnostics cache (push), keyed by file, with the document version of every publish.
- A freshness wait: the answer is taken only for the synced document version or newer, after a quiet period, with a timeout and an explicit note when it is hit. Pull diagnostics are used when the server supports them.
- A pure formatter, locked by golden tests: per-file header with counts, one line per diagnostic, `clean`, per-file truncation with counts.
- `tools/list` shows four tools. The CLI passes the new tool to the core.

## Capabilities

### New Capabilities
- `diagnostics`: the contract of `lsp_diagnostics`: inputs, output format, freshness, truncation, errors.

### Modified Capabilities
- `mcp-server`: `tools/list` returns four tools.

## Impact

- New: `src/lsp/diagnostics.ts`, `src/tools/diagnostics.ts`, `src/tools/format/diagnostics.ts`, tests, golden files.
- Changed: `src/lsp/server-handle.ts` (cache, wait, pull), `src/core/args.ts` (shared `file` spec), `src/tools/index.ts`, `src/cli.ts`, e2e tests.
- No new dependencies. No change of the package contents.
