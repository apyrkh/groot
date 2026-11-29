## Why

The agent can read and check code, but it cannot change a symbol safely. Build-order item 7 adds `lsp_rename`: a workspace-wide rename that is applied to disk. Done when a rename across packages is correct, and a concurrent edit aborts it with nothing written.

## What Changes

- New tool `lsp_rename` with the common position input plus `newName` and `dryRun` (default false).
- Rename flow: open dependent projects, `prepareRename` (when supported), `textDocument/rename`, then validate the `WorkspaceEdit` (text edits only, inside the root, not under `node_modules`, `.git` or other ignored dirs).
- Safe apply: every touched file is synced through the `DocumentStore`, new texts are computed in memory, a pre-write guard compares each file with the snapshot the edit was computed on, files are written with temp file + rename, and a failure rolls back the files already written. BOM, line endings and file mode are kept.
- After a write the store sends `didChange` for each file, so the server and disk agree.
- A pure formatter locked by golden tests: header with edit and file counts, then one line per file with `line:col` positions. `dryRun` shows the same without writing.
- Runtime adapter gets `writeFile`, `rename` and `remove`; `stat` gets `mode`.
- `tools/list` shows five tools.

## Capabilities

### New Capabilities
- `rename`: the contract of `lsp_rename`: inputs, output, validation, safety guard, atomic write and rollback.

### Modified Capabilities
- `mcp-server`: `tools/list` returns five tools.

## Impact

- New: `src/tools/rename.ts`, `src/tools/format/rename.ts`, `src/core/workspace-edit.ts`, `src/core/write-files.ts`, tests and golden files.
- Changed: `src/runtime/*` (fs write primitives), `src/lsp/document-store.ts` and `src/lsp/server-handle.ts` (snapshot access), `src/tools/index.ts`, e2e tests.
- No new dependencies. No change of the package contents.
