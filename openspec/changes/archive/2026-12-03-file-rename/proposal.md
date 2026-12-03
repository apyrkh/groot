## Why

A file or module move is a multi-file refactor where text search is weak: relative paths change per importer (`./util/math`, `../../util/math`), Python has dotted and relative forms, and Java also needs the `package` line. Agents now do `mv` plus `rg` plus many edits, and still miss importers or break the build. The language servers can compute these edits (`workspace/willRenameFiles`). This fits D6 "safe refactors" (D6 item 2).

## What Changes

- New tool `lsp_move_file`: move or rename one file and update every import the language server knows of. Input: `file`, `newPath`, `dryRun` (default false). Applied to disk like `lsp_rename`.
- Same safety rules as `lsp_rename`: edits only what the server returns, the same edit checks, pre-write guard, atomic write with rollback, sync after write. The move itself is part of the same all-or-nothing write.
- Lists the text mentions it left (the old module path in comments, strings, files outside the project), like the `lsp_rename` leftovers list.
- Clear "not supported" errors: when the server has no `willRenameFiles`, or the engine cannot do this kind of move.
- One file only. No folder moves (see design).
- Guide line and instructions block line for the new tool.
- One A/B task: a file move in hono, with and without groot.

Server support (spike S8, `spikes/results/s8-file-rename.json`):
- `typescript-language-server` 6.1.0: yes (files and folders).
- `tsgo` (TypeScript 7.0.2): yes.
- `basedpyright` 1.40.2: only a rename inside the same folder. A move to another folder gives wrong edits, so groot refuses it.
- `pyright` 1.1.414: no (`Unhandled method`).
- `jdtls` 1.63.0: yes, when the target package folder exists. A move into a new folder gets no edit, so groot refuses it.

## Capabilities

### New Capabilities
- `file-move`: the `lsp_move_file` tool: input, support check, edit request and checks, write order and rollback, sync after the move, output format, text mentions left.

### Modified Capabilities
- `agent-guide`: the guide and the agent instructions block name `lsp_move_file` for moving or renaming a file.
- `lsp-lifecycle`: the initialize handshake declares the `workspace.fileOperations` client capability, and server file-operation capabilities are parsed.
- `benchmark`: one new A/B task with a file move.

## Impact

- New: `src/tools/move-file.ts`, `src/tools/format/move-file.ts`, golden tests and fixtures.
- Changed: `src/lsp/caps.ts` (willRename filters, didRename), `src/lsp/server-supervisor.ts` (client capability), `src/providers/types.ts` (one optional `EngineSetup` field for move limits), the Python and Java engines (set that field), `src/core/mentions.ts` (search for a path pattern, not only an identifier), the runtime adapter (create a folder), `src/core/write-files.ts` (create and roll back new folders), `src/guide.ts` and its generated copies, `bench/ab/tasks.ts`.
- No new dependency. Tool schema stays under the 1,800-token budget (now 1,181).
