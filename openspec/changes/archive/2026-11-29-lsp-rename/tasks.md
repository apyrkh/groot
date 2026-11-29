## 1. Runtime and store

- [x] 1.1 Runtime adapter: `writeFile`, `rename`, `remove`, `FileStat.mode`; verify with adapter tests on Bun and Node (mode kept, rename over, remove missing is ok)
- [x] 1.2 `DocumentStore.peek` and `ServerHandle.snapshot` (no refresh); verify with store tests

## 2. Core

- [x] 2.1 `core/workspace-edit.ts`: parse `changes` and `documentChanges`, reject resource operations, root and ignored dirs, overlaps; apply edits to text (CRLF, CR, UTF-16, BOM); verify with unit tests
- [x] 2.2 `core/write-files.ts`: guard, temp write, rename, rollback, restore check; verify with unit tests (mismatch writes nothing, failure rolls back, mode kept, no temp left)

## 3. Tool

- [x] 3.1 Pure formatter (applied, dry run, caps with counts); verify goldens
- [x] 3.2 `lsp_rename` tool (dependents, prepareRename, rename, validate, guard, write, sync); wire into `src/tools/index.ts`

## 4. Real engine

- [x] 4.1 Golden tests on both fixtures: single-package rename, cross-package rename in the monorepo including the spec project, dryRun, invalid new name, not-renameable position, resource operation refused; each test on a fixture copy
- [x] 4.2 Safety tests: concurrent edit between compute and write aborts with nothing written; write failure rolls back; BOM and CRLF kept; follow-up references and diagnostics see the rename
- [x] 4.3 MCP e2e lists 5 tools and runs a dryRun under Bun and Node

## 5. Wrap-up

- [x] 5.1 `bun run check` passes; no leftover tsserver processes; `npm pack --dry-run` unchanged; no fixture changes in git
