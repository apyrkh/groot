## 1. Position resolution

- [x] 1.1 `src/core/position.ts`: line splitting (LF, CRLF, CR, BOM), identifier word boundaries, ±3 search, occurrence, column, errors, notes, UTF-16 result; add note helpers to `src/core/notes.ts`; verify unit tests for drifted lines, several matches, occurrence, column, not found, out of range, non-ASCII (emoji, CJK, combining), CRLF, BOM
- [x] 1.2 Shared position `ArgSpec` table in `src/core/args.ts`; verify a unit test that the JSON schema and validation accept it

## 2. Document sync

- [x] 2.1 Extend the fake LSP server to track `didChange` and `didClose` (versions and text) in `fake/state`; verify existing tests still pass
- [x] 2.2 `src/lsp/document-store.ts`: stat checks, `didOpen`/`didChange`/`didClose`, versions, coarse-mtime re-read, LRU 50, mutex, deleted files; verify unit tests with temp files and a recording sink
- [x] 2.3 Wire the store into `ServerHandle` (`sync`, `open` alias, restart re-open with current text); verify fake-server tests for outside edit, deleted file, concurrent syncs, LRU eviction and restart
- [x] 2.4 `ctx.server(file)` returns `text`, `version` and `locate(input)`; verify a tool-core test that resolves on an outside-edited file in one call

## 3. Integration and wrap-up

- [x] 3.1 Integration: real ts-ls sees an outside edit (definition after edit) and the Node harness runs a sync case; verify under Bun and Node
- [x] 3.2 `bun run check` passes; no leftover tsserver processes; `npm pack --dry-run` lists only README.md, dist/cli.js, package.json
