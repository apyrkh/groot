## Why

Every `groot` command so far starts from a symbol name or a file. Agents often start from a word that is not a symbol: a domain term, a string, a config key, a route. Today they run `rg -n <pattern>` and then read around the hits with `sed -n` or `cat`. The owner gave the go on 2026-12-04 to build `groot grep` as an experiment, before a day of real usage is measured: the text search and the structure in one call. Each hit is shown under the function, method or class member that encloses it, with that symbol's line range, so the next read can be small and exact (`groot at`, `sed -n a,bp`).

## What Changes

- New `groot grep <pattern> [path …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]`.
  - The pattern is a JavaScript regex (`u` flag); `-F` literal, `-i` ignore case, `-w` whole word. An invalid pattern is one error line that names the flavor.
  - Scope: the working directory, or the given files and folders. Files come from the tree scan (`scanTree`, git-aware): tracked and untracked files that git does not ignore, without the provider's ignored folders. Test files are left out unless `--tests`; one line says how many hits that left out.
  - The search runs inside groot (no `rg` needed).
  - Output: hits grouped by file; in a TS/JS file, by the enclosing symbol from the server's document symbols (the rule of `groot at`), with `(lines a-b)`, or `top level`. Other files (JSON, Markdown, YAML…) come after a separator line, as plain `line: text`.
  - Size: 50 hits by default, an honest "more" line, lines cut at 100 characters around the match, `--files` for counts per file. The total is always given.
  - Symbols for at most 100 TS/JS files per call (the one-shot budget); further files are shown without symbols, with a note.
  - Exit 0 with hits; exit 1 with no hits (stdout `no hits`, stderr empty) or on an error (one stderr line).
- `--` ends the flags; `-F`, `-i`, `-w` and `-n` (a no-op) are short flags of `grep` only.
- `--help` gets the `grep` form and its flavor line (28 lines). The instructions block gets one line; its budget goes from 410 to 450 tokens (the block is 442).
- The TS provider gets `isTestFile` (the rule `symbolTier` already used). `scanTree` can also list the files the provider does not claim.

## Capabilities

### Modified Capabilities

- `shell-command`: a new command, flags, exit code of `grep`, the instructions block.

## Impact

- Code: new `src/shell/grep.ts`, `src/shell/grep-format.ts`, `src/shell/paths.ts`, `src/core/text-files.ts`; `src/shell/shell.ts`, `src/shell/format.ts`, `src/groot.ts`, `src/guide.ts`, `src/core/dependents.ts`, `src/providers/types.ts`, `src/providers/ts/index.ts`.
- Tests: `test/shell/grep.test.ts` (real server), `test/shell/grep-unit.test.ts` (stub core); new goldens `grep-*`; updated goldens `help`, `instructions`. MCP goldens do not change.
- Docs: README block and one sentence, `skills/groot/shell-instructions.md`, a dated note with numbers under D9 in `docs/project-context.md`; `bench/grep-speed.ts`.
- MCP tools: unchanged.
