## 1. Baseline

- [x] 1.1 On the branch, before any code change, run `bun run verify`; save the test count (pass/skip/fail) — 872 pass, 8 skip, 0 fail

## 2. Server capabilities and engines

- [x] 2.1 Declare `workspace.fileOperations { willRename: true, didRename: true }` in the client capabilities (`src/lsp/server-supervisor.ts`); parse `willRenameFiles` and `didRenameFiles` in `src/lsp/caps.ts`; verify with new cases in the caps tests (declared with filters, missing, `didRename` missing)
- [x] 2.2 Add `checkFileMove?` to `EngineSetup` (`src/providers/types.ts`) and expose it on the server handle; verify `bun check` passes
- [x] 2.3 basedpyright engine: refuse a move that changes the folder (design.md Decision 2 text); verify with a unit test of the hook (same folder passes, other folder refused)
- [x] 2.4 jdtls engine: refuse a move into a folder that does not exist. First check by a throwaway run (spike S8 style) whether an empty existing folder is enough for jdtls; set the message to match; verify with a unit test of the hook — built differently: a real move creates and announces the folder first, the hook refuses only a dry run (design.md "Build findings")

## 3. Core

- [x] 3.1 Runtime adapter: add `mkdir` (recursive, returns the folders it created) for Bun and Node; verify the runtime parity tests and `test/architecture.test.ts`
- [x] 3.2 `src/core/mentions.ts`: accept a regex as well as an identifier; skip a match that lies inside an edit range; verify the existing mentions tests pass unchanged and new cases pass (match inside a range skipped, path pattern)
- [x] 3.3 `parseWorkspaceEdit`: an option that maps edits of a given new path to the old path (the move groot itself makes); verify with a unit test (edits under old and new URI meet in one file; a create operation is refused)

## 4. Tool and output

- [x] 4.1 `src/tools/format/move-file.ts`: pure formatter (design.md Decision 6), sharing the file list and mentions block with `format/rename.ts`; verify with golden tests (applied, dry run, 0 edits, over the caps, mentions)
- [x] 4.2 `src/tools/move-file.ts`: input checks, support and engine checks, dependents and readiness, request, plan, mentions, write with folder creation and rollback, sync (design.md Decisions 1-5); register it in `src/tools/index.ts`; verify `bun check` and the schema budget test (under 1,800)
- [x] 4.3 Error tests: folder input, target exists, other language, case-only move, server without `willRenameFiles` (fake server), engine refusal, file operation in the edit, concurrent edit, write failure with a new folder (folder removed, old file intact)

## 5. Real engines

- [x] 5.1 TS fixture (ts-ls and tsgo): move to a new folder with `./`, `../` and `export *` importers and a comment mention; verify the golden output and a clean `lsp_diagnostics` after
- [x] 5.2 Python fixture (basedpyright): same-folder rename updates absolute and relative imports and lists the `from ..x.old` line as a mention; a move to another folder is refused
- [x] 5.3 Java fixture (jdtls): move to an existing package updates `package` and imports; a move into a new folder is refused
- [x] 5.4 pyright fallback (if the test setup has it, else a fake server): the "not supported" error — fake server (pyright is not a repo dependency)

## 6. Guide

- [x] 6.1 `src/guide.ts`: one guide line for `lsp_move_file` (merge with the rename line if it reads well), budget 250 → 270; one instructions-block line; regenerate `skills/groot/SKILL.md`, `skills/groot/agent-instructions.md` and the README block; verify the guide, block and sync tests

## 7. Measure and checks

- [x] 7.1 Add task `hono-move-url` to `bench/ab/tasks.ts` with its check and a reference patch (spec "File move A/B task"); verify that the reference passes and an untouched copy fails (`bench/ab/selftest.ts`)
- [x] 7.2 Run `lsp_move_file` with `dryRun` on the hono clone for the task's move; record edits, mentions and time in the PR text — in design.md "Build findings"
- [x] 7.3 Dry-run the A/B plan (10 runs, estimate). Ask the user before any paid run; put the results in `docs/BENCHMARKS.md` after — the user said yes; 8 of 10 runs (one plain timeout booked its $0.50 cap, stop at $1.20 booked, $0.70 spent); plain 3/4, groot 4/4, groot used in 4/4 runs; no turn or $ saving (docs/BENCHMARKS.md "File move")
- [x] 7.4 Run `bun run verify`; verify it is green with the task 1.1 count plus the new tests — 912 pass, 9 skip, 0 fail
- [x] 7.5 Stop any LSP, JVM or Gradle process left by the test runs
