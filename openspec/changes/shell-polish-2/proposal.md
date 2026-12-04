## Why

The 0.7.0 reviews left four weak points in the `groot` shell command (the user gave the go on 2026-12-04):

1. Notes and errors that say "repeat the call" are wrong in a one-shot process: a repeat starts a new process that loads the same projects.
2. A name used in more than 16 packages gave only a cut list, never an answer, although the per-call budget (16 projects, 12 dependent files, 50 open files) exists for a long-lived server's memory, not for a process that exits.
3. A declaration in a file that no `tsconfig.json`/`jsconfig.json` owns (`scripts/` outside every `include`) was not found by name: `groot refs buildAll` said `no symbol named "buildAll"`, and with a second declaration in a project, `groot rename` renamed that one and wrote.
4. `.gitignore` was not honoured by the tree scans (warm-up, dependents, text mentions).

## What Changes

- **One-shot mode.** The tool core gets `oneShot` (set by the shell bin). It uses a larger load budget: 200 open files per server, 100 projects per workspace search, 100 dependent files per step (the MCP server keeps 50, 16 and 12). Its notes say what was not covered and what to do (search those files as text, a longer query, `--dry-run`), never "repeat the call". The same notes name `--dry-run` instead of `dryRun=true`.
- **Files that no config owns.** The name search warm-up also opens the isolated files whose text holds the query (any case, whole-word first), in a root that has configs too, within the open-file limit; files left closed make the search cut (`(<N> more files hold the query but stayed closed ...)`), so the shell lists and never writes.
- **`.gitignore`.** `scanTree` (warm-up, dependents, rename and move text mentions) skips what git ignores, from `git ls-files --cached --others --exclude-standard` run through the runtime adapter (`Runtime.gitFileList`). Nested repositories and submodules are walked whole. Without a git work tree, with git missing or failing, or with an empty list, the walk is as before. Provider ignored folders still apply on top. Edit refusals (`node_modules`, `.git`, provider ignored folders) are unchanged.

## Capabilities

### Modified Capabilities

- `shell-command`: one-shot budget and notes.
- `workspace-symbol`: isolated files in a root with configs.
- `lsp-lifecycle`: the scan skips what git ignores.

## Impact

- Code: `src/core/{budget,tool-core,workspace,dependents,notes}.ts`, `src/lsp/server-handle.ts`, `src/core/registry.ts`, `src/runtime/{types,node}.ts`, `src/tools/{rename,move-file,references,workspace-symbol}.ts`, `src/tools/format/workspace-symbol.ts`, `src/boot.ts`, `src/groot.ts`, `src/shell/format.ts`.
- MCP output: no golden changed. MCP text changes only through the git filter: a repo with a `.gitignore` no longer scans ignored files.
- Tests: `test/shell.test.ts` (real tsgo, generated monorepos), `test/core/scan-git.test.ts`, `test/core/notes.test.ts`.
