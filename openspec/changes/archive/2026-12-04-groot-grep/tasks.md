## 1. Files and tests

- [x] 1.1 `scanTree` option `others`: also list the kept files the provider does not claim (walk limit counts them)
- [x] 1.2 `listTextFiles` and `readTextFile` (8 MB bound) in `src/core/text-files.ts`
- [x] 1.3 Provider hook `isTestFile`; the TS provider uses it for `symbolTier` too

## 2. The command

- [x] 2.1 Pattern: JavaScript regex with `u`, `-F`, `-i`, `-w`; one error line that names the flavor
- [x] 2.2 Scope: working directory or paths; a named file always searched; missing path and empty folder are errors
- [x] 2.3 Search inside groot: batches of 64, a whole-text pre-check, binary and large files counted
- [x] 2.4 Page by hit (`--limit` 50, `--offset`), `--files` by file; tests left out unless `--tests`
- [x] 2.5 Symbols from `outline` for at most 100 TS/JS files of the page (first call alone, then 8 at a time); `enclosingSymbol` groups
- [x] 2.6 Pure formatters `formatGrep` and `formatGrepFiles`; exit 0 with hits, 1 with none or on an error
- [x] 2.7 Flags: `--` ends flags; `-F`, `-i`, `-w`, `-n` for `grep` only

## 3. Help, block, docs

- [x] 3.1 `--help`: the `grep` form, an example, a flavor line, the exit line (28 lines)
- [x] 3.2 One block line, budget 450 (block 442); README and `skills/groot/shell-instructions.md` in sync
- [x] 3.3 `bench/grep-speed.ts`; numbers under D9 in `docs/project-context.md`, no verdict

## 4. Tests and verify

- [x] 4.1 Real-server goldens on a temp copy of the `shell` fixture: one hit, one symbol, workspace (top level, non-code, tests line), limit, `--files`, `-w`, invalid pattern
- [x] 4.2 Stub tests: pattern, line cut, structure bound, notes, failed outline, `--files` paging, short flags
- [x] 4.3 `bun run verify` green; MCP goldens unchanged

## 5. Review fixes

- [x] 5.1 Time bound: the search runs in a worker (`Runtime.startWorker`), stopped after 10 s with an error
- [x] 5.2 No phantom line after a final line break; BOM cut before the pre-check
- [x] 5.3 Files git keeps under skipped folders: counted in a note, searched when named
- [x] 5.4 No hits: exit 0; help and spec say so
- [x] 5.5 Notes name the large and binary files (up to 3); a folder outside the workspace is its own error
- [x] 5.6 Code review: the bound counts worker time only; a dead worker fails at once; an outline that throws is a file without symbols; skipped files read up to 1,000; the walk-cap note no longer says a path helps
