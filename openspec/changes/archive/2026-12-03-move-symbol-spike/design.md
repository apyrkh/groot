## Context

- `lsp_move_file` (D6) uses `workspace/willRenameFiles` and moves a whole file. Spike S8 (see `2026-12-03-file-rename`) showed ts-ls and tsgo both answer it correctly. A symbol move is a different request: a code action.
- `lsp_rename` and `lsp_move_file` apply only what the server returns, with snapshots, version checks and rollback. A symbol move tool would reuse that, but only if the server returns a complete edit.
- The harness exists: `spikes/lib/lsp.ts` (mini client), `spikes/lib/engines.ts` (`makeClient`, tsgo through `typescript7`), `spikes/repos.ts` (pinned repos), `s8-file-rename.ts` (a file-edit spike to copy from).

## What the spike tests (the LSP path)

- Request: `textDocument/codeAction` for the range of the declaration, with `context.only` set to `["refactor.move"]` (also try `["refactor"]` and no filter, in case a server names the kind differently). Record every returned kind and title.
- Expected actions (to verify, not assumed): "Move to file" (`refactor.move.file`) and "Move to a new file" (`refactor.move.newFile`).
- How the server returns it is part of the answer:
  - a direct `edit` (a `WorkspaceEdit` with a create-file operation, or edits for a new file);
  - or a `command`. ts-ls uses `_typescript.moveToFileRefactoring` with arguments (action, document, range); the target file is chosen by the client. The spike checks whether the target can be passed in the arguments or comes through a client request (`window/showQuickPick`-style, which groot cannot answer) and whether `workspace/executeCommand` makes the server send `workspace/applyEdit` back.
  - tsgo: record which of its code actions exist. It may offer none for move refactors, and then the answer is "not supported on tsgo".
- Edit shape matters: file operations (create) and `documentChanges`. groot's `parseWorkspaceEdit` already knows renames; a create is new. The spike records it, and does not build handling.
- The client declares `workspace.applyEdit` and `workspace.workspaceEdit.resourceOperations: ["create","rename","delete"]` for the move runs.

## Test repos

- `hono` (single package, tsconfig references) and `tse` (typescript-eslint, pnpm monorepo with package references), as pinned in `spikes/README.md`. The bench repos are reused as they are; no new repo.
- Each run works in a fresh copy of the clone (`cp -R`, with `node_modules` kept so `tsc` works). The target is a new file in the same package or an existing file chosen by the case.
- Baseline per repo and project: the project's own `tsc --noEmit -p <tsconfig>` error list before the move. "New errors" means errors after the move that are not in the baseline (compared by code and message, not by line).

## Cases (per repo, per engine)

1. **Exported function**, used by several files through relative imports. Move to a new file.
2. **Exported class**, same, move to an existing file in the same folder.
3. **Symbol used through a barrel re-export and a path alias.** The symbol is exported again from an `index.ts` and imported by a path alias in another package or folder (`tse`: package aliases; `hono`: an alias if its tsconfig has one, else the barrel only; if a repo has no alias, the case is recorded as "no alias in this repo" and not counted for it).
4. **Symbol with local dependencies in the old file.** It uses a non-exported helper, a type and an import of the old file. The move must export the helper or move it, and copy the imports it needs.

Symbols are picked once per repo by hand (listed in the result file), small and real, not invented. Cases are fixed before the first run; no case is added after seeing results.

## What "reliable" means (pass or fail)

A case passes on an engine only if all hold:

1. The server offers the move and the spike can apply it with plain LSP messages that a groot tool could send (no UI choice from a human).
2. After the edit is written, the project's own `tsc` reports **no new errors** (the number of new errors is 0).
3. The symbol is no longer declared in the old file and is declared once in the target.
4. No importer outside the edit still imports the symbol from the old path (a text check, only to confirm what `tsc` accepted through re-exports is not left half done: an old-path import that still compiles because the old file re-exports counts as a pass only if the server meant it, and is noted).

An engine is **reliable** only if all cases pass on both repos. A single failure, a crash or an empty edit makes it not reliable, and the failing step is named. Any "it needs a manual step" counts as a fail for that case.

## Output

- `spikes/results/s11-move-symbol.json`: per repo, case and engine: pass or fail, kinds and titles seen, request and response shape (no file bodies), new `tsc` errors, wall time.
- `docs/project-context.md` A7: "Spike S11 result (date)": a short table-free list per engine, the request that worked, the failing cases, and a recommendation: build `lsp_move_symbol` on engine X in the next build order, or drop it. D7 item 6 gets one line with the outcome.

## Decisions without the user

- The pass rule is tsc-based (no new errors) plus the old file no longer declaring the symbol. It is stricter than "the edit looks right" and cheap to check. I chose it inside D7 item 6.
- Two engines only: ts-ls and tsgo. No vtsls. Python and Java are out of scope (item 6 is TS only, D7 language rules).
- Spike lives in the existing harness as `s11-move-symbol.ts` (S11 follows S8). Reused helpers are added to `spikes/lib/` only if two scripts need them.
- Edits are applied by the spike's own small writer in a copy. The groot `lsp_rename` writer is not reused, so `src/` stays untouched.
- Spike cost is $0: no agent runs, no A/B. A value test (A/B) belongs to the build item, if it exists.
- A server that needs a UI target choice is "not reliable" unless the target can be given in the command arguments.

## Risks / Trade-offs

- [ts-ls move may rely on a client UI step or private command] -> the spike records it as the answer; not a spike failure.
- [tsgo may offer no move refactor] -> a valid result: "not supported on tsgo", and a tool would use ts-ls for it (the tsgo-default item then needs the same exception).
- [Pass depends on the picked symbols] -> the symbols are listed in the result; four cases on two repos give 8 runs per engine, enough to see a pattern, not a proof.
- [Server may change import style, not just paths (for example alias vs relative)] -> only tsc errors decide pass; style differences are noted.
- [Results for macOS arm64 only] -> noted in the result.

## Build deviations (recorded at apply time)

- Case 2 (class) moves to a new file, not an existing one: ts-ls offers only "Move to a new file", and tsgo offers no move action. "Move to file" is not offered by either, which is part of the result.
- `tse` was not in the shared clone cache, so it was cloned once into this worktree's `spikes/.cache` at the pinned SHA. `hono` came from the main checkout (`S11_DIR_HONO`), copied with `cp -cR` and never written to.
- `tse` uses `tsc -b` on the package build and spec configs (the project's own build), after one build of the prepared copy; `hono` uses `tsc --noEmit -p` on `tsconfig.build.json` and `tsconfig.spec.json`.
- The spike client answers `workspace/applyEdit` with `{ applied: true }` (additive change in `spikes/lib/lsp.ts`) because ts-ls sends the edit that way.
- The "old path import that still compiles" rule (pass rule step 4) was not needed: no case left such an import.
