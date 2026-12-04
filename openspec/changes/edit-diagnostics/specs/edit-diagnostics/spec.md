## Purpose

The edit tools (`lsp_rename`, `lsp_move_file`) tell the agent in the same answer whether the edit added errors to the files it wrote, so the agent needs no separate type check turn.

## ADDED Requirements

### Requirement: Which files are checked
After a real (not `dryRun`) `lsp_rename` or `lsp_move_file` that wrote files, the tool SHALL check the files whose text it changed and the moved file, under their path after the edit (a moved file under its new path). It SHALL NOT check other files. When more files were written than the check limit (40), the block SHALL say that the errors were not checked and why. A `dryRun` answer SHALL NOT have the block.

#### Scenario: Move checks the moved file and its importers
- **WHEN** `lsp_move_file` moves `src/util/math.ts` to `src/lib/math.ts` and edits the imports in `src/app.ts` and `src/index.ts`
- **THEN** the check covers `src/lib/math.ts`, `src/app.ts` and `src/index.ts`, and no other file

#### Scenario: Dry run
- **WHEN** `lsp_rename` runs with `dryRun: true`
- **THEN** the answer is as before, with no error block

### Requirement: New errors only
An error or warning SHALL count as new when it is in a checked file after the edit and the same file before the edit did not have one with the same code and message as often. Lines and columns SHALL NOT be compared. For a moved file, its errors before the edit are those of its old path. Info and hint diagnostics SHALL NOT be reported.

#### Scenario: Old error is not repeated
- **WHEN** a written file had error `TS2322 Type 'string' is not assignable to type 'number'.` before a rename, and still has it after (on another line)
- **THEN** that error is not in the block

#### Scenario: Broken import is new
- **WHEN** a move leaves an import that names a missing export
- **THEN** the block lists that error with its file, line, column, code and message

### Requirement: The server that reports errors
The errors SHALL come from the server that `lsp_diagnostics` uses for the file (the `diagnostics` purpose). On a TypeScript workspace below version 7 that is the ts-ls server with the workspace TypeScript, never tsgo.

#### Scenario: TS 6 workspace
- **WHEN** a rename runs on a workspace with TypeScript 6 and tsgo serves the rename
- **THEN** the errors before and after the edit come from the ts-ls diagnostics server

### Requirement: Time cap
The check SHALL add at most a fixed time to the call (the cap, shared by the read before the write and the read after it). The write SHALL NOT wait past the cap. When the cap is hit, or a diagnostics answer is stale, or the server fails or is importing, the block SHALL be one line that the errors were not checked, with the reason, and SHALL name `lsp_diagnostics`. The tool SHALL NOT say there are no new errors unless both reads finished.

#### Scenario: Cold server
- **WHEN** the diagnostics server is still starting when the cap is hit
- **THEN** the edit is written as usual and the block says `new errors not checked: the checker took longer than <cap> s (lsp_diagnostics checks the changed files)`

#### Scenario: Cancel
- **WHEN** the call is cancelled during the write
- **THEN** the answer keeps its "cancel arrived during the write" note and has no error block

### Requirement: Block format
The block SHALL come after the file and mention lines and before the notes. It SHALL be plain text from a pure formatter, locked by golden tests:
- no new errors: `no new errors in N changed file(s)`;
- new errors: `new errors in the changed files: <counts>` (counts like `2 errors, 1 warning`), then at most 5 lines `<E|W> <path>:<line>:<column>  <code> <message>`, errors first, then by path and line, then `+K more (lsp_diagnostics lists them)` when more;
- not checked: `new errors not checked: <reason> (lsp_diagnostics checks the changed files)`.

#### Scenario: Many new errors
- **WHEN** a move adds 7 errors in 3 files
- **THEN** the block has the count line, 5 error lines, and `+2 more (lsp_diagnostics lists them)`
