# Proposal

## Why

In the second usage project, on 0.12.0, 7 `groot check` calls failed on the limit of 20 files, all from shell globs. `check` said `clean`, then `tsc` found errors in test files that import the checked file, and the answer did not say that those files were not checked. Below TypeScript 7, `check` cost about 0.5 s per file. Two output faults showed in the same sessions: `def --no-body` cut a multi-line signature, and `grep` printed a one-line statement twice.

## What Changes

- `groot check` takes any number of files, checked in batches that fit the open-file limit.
- The `check` answer ends with one note: files that import these were not checked. The instructions line says the same. groot does not check importers: the project's type check does that.
- `check` waits for readiness once per batch, not once per file.
- `def --no-body` prints ` (lines a-b)` and the whole signature, at most 10 lines.
- `grep`: a hit in a one-line top-level statement of a TS/JS file is printed once, under `top level`.

## Capabilities

### Modified Capabilities
- `diagnostics`: "Input" (no file limit); new "Importers note".
- `shell-command`: the `check` line of "Commands", "Check files", "Text search".
- `read-tools`: "lsp_definition output" (without `body`).

## Impact

`src/tools/diagnostics.ts`, `src/shell/shell.ts`, `src/guide.ts` and its copies, `src/tools/definition.ts`, `src/tools/format/definition.ts`, `src/tools/enclosing.ts`, `src/providers/ts/signature.ts`, `src/shell/grep.ts`; tests and goldens.
