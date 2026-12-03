## 1. Harness

- [x] 1.1 Check that `spikes/.cache/hono` and `spikes/.cache/tse` are at the pinned SHAs and installed, and that `spikes/node_modules/typescript7/bin/tsc --version` prints the pinned TS 7 version; if not, run the setup in `spikes/README.md`
- [x] 1.2 Record a `tsc --noEmit -p <tsconfig>` baseline error list for the chosen projects of each repo; verify it is stable over two runs
- [x] 1.3 Add to `spikes/lib/` (only if needed) a `codeAction` request, `workspace/executeCommand`, a `workspace/applyEdit` handler, and a small edit writer that handles `changes`, `documentChanges`, create, rename and delete in a copy; verify with `bunx tsc -p spikes --noEmit`
- [x] 1.4 Add the copy helper (fresh copy of a clone per run, removed after) and check `git -C <clone> status` is clean after a run

## 2. Spike script

- [x] 2.1 Pick the symbols for the four cases on `hono` and `tse` by hand and list them with file and line in the script; verify each compiles in the baseline
- [x] 2.2 Write `spikes/s11-move-symbol.ts`: for each repo, case and engine (ts-ls, tsgo), request code actions with `only: ["refactor.move"]`, record kinds and titles, apply the move (direct edit or command), run `tsc`, and score by the pass rule in design.md; verify with a one-case smoke run per engine
- [x] 2.3 Save `spikes/results/s11-move-symbol.json` through the redacting writer (no file bodies, no local paths)

## 3. Run

- [x] 3.1 Run the full spike with nothing else heavy running; verify the result file has a pass or fail and a reason for every repo, case and engine
- [x] 3.2 Check by hand every fail, to separate a server gap from a spike mistake; fix the spike and re-run only for spike mistakes
- [x] 3.3 Scan the results for private data: `rg -i "/Users/|/home/|gmail|@[a-z0-9-]+\.(com|org|net)" spikes/results/s11-*.json` finds nothing

## 4. Record

- [x] 4.1 Write "Spike S11 result (<date>)" into A7 of `docs/project-context.md`: versions, per engine the request that worked, per case pass or fail, the reliable verdict per engine, and a recommendation for the next build order (a tool item with its engine rule, or drop it); verify every number matches the JSON
- [x] 4.2 Add one line with the outcome to D7 item 6; do not change any other item, a locked decision or the scope
- [x] 4.3 Run `bun run verify` and confirm `git diff --stat main -- src` is empty
- [x] 4.4 Scan the whole diff except this change's plan files: `git diff main -- . ':!openspec/changes/move-symbol-spike' | rg -i "/Users/|/home/|gmail|@[a-z0-9-]+\.(com|org|net)"` finds nothing
- [x] 4.5 Stop leftover language server processes (`pgrep -fl 'tsserver|typescript-language-server|tsgo'`) and remove the run copies
