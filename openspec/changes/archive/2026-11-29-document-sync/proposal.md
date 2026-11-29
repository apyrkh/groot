## Why

Agents edit files with their own tools, outside groot, and they give positions as `file + line + symbol`, often a few lines off. Every tool needs two services before it can talk to a language server: find the exact position from that loose input (A2), and make sure the server sees the current disk text (A5). Build-order item 4 (`document-sync`) builds both as core services. The tools arrive in later items.

## What Changes

- Add a pure position resolver (A2 rules): read the line from the synced text, find the symbol with identifier word boundaries, search ±3 lines, handle several matches with the `occurrence` input and a note, `column` wins over `symbol`, and give a short error with the line text when nothing is found. It converts to LSP coordinates (0-based line, UTF-16 offset) and handles CRLF and a BOM.
- Add a shared neutral argument table for the common position input (`file`, `line`, `symbol`, `column`, `occurrence`), for later tools to reuse.
- Add `DocumentStore` (A5 sync): per-server, disk is the source of truth. Before every request it checks `mtimeMs` and `size` of the target and of all open documents, then sends `didOpen`, a full-text `didChange` with `version+1`, or `didClose`. LRU cap of 50 open documents. A per-server mutex makes the sync step atomic.
- `ServerHandle.open` becomes a sync call that returns the synced text and version. The server restart keeps re-opening tracked documents with their current text.
- `ctx.server(file)` returns the synced text and version, plus a `locate(input)` helper that resolves a position on that exact text.
- Extend the fake LSP server and tests: outside edits, drifted lines, several matches on a line, non-ASCII lines, CRLF/BOM, deleted files, LRU eviction, concurrent syncs.

## Capabilities

### New Capabilities
- `position-resolution`: how loose `file + line + symbol` input becomes an LSP position, with notes and errors.
- `document-sync`: how the server's open documents follow the disk.

### Modified Capabilities
- None as deltas. `ToolContext.server` gains fields; `tool-core` and `lsp-lifecycle` requirements still hold.

## Impact

- New code: `src/core/position.ts`, `src/lsp/document-store.ts`; changes in `src/lsp/server-handle.ts`, `src/core/tool-core.ts`, `src/core/args.ts`, `src/core/notes.ts`.
- Tests: new unit tests and fake-server tests; the integration harness (Bun and Node) gets a sync case.
- No new dependencies. `tools/list` stays empty. Package contents do not change.
