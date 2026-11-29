## 1. Harness

- [ ] 1.1 Check that `spikes/.cache/hono` and `spikes/.cache/tse` are at the pinned SHAs (`git -C <dir> rev-parse HEAD`) and that `spikes/node_modules/typescript7/bin/tsc --version` prints 7.0.2; if not, re-run the setup in `spikes/README.md`
- [ ] 1.2 Save `npm pack --dry-run --json --ignore-scripts` (after `bun run build`) and verify it matches `spikes/results/npm-pack-baseline.json` file for file; this is the "before" proof
- [ ] 1.3 In `spikes/lib/lsp.ts`, add `general.positionEncodings: ["utf-16"]` to `CAPABILITIES`, keep the `initialize` result, and add a persistent notification listener plus `prepareRename`, `hover` and `pullDiagnostics` requests; verify with `bunx tsc -p spikes --noEmit`
- [ ] 1.4 In `spikes/lib/engines.ts`, add the `tsgo` engine (`node_modules/typescript7/bin/tsc --lsp --stdio`), `S4_ENGINES`, the `saveResult` writer that redacts the checkout path to `<repo>/` and the home dir to `~`, and move `dependents()` and `stableRefs()` here from `s2-variants.ts`; verify with `bunx tsc -p spikes --noEmit` and a one-off `initialize` + `definition` on `tse` for each engine
- [ ] 1.5 Wire the shipped `Readiness` (`src/lsp/readiness.ts`) and `parseCapabilities` (`src/lsp/caps.ts`) into a small spike helper by import, with no change to `src/`; verify `git diff --stat src` is empty

## 2. S4 script

- [ ] 2.1 Write `spikes/s4-tsgo.ts` phase `bakeoff`: cold start, RSS after first and after all, references without and with dependents, `prepareRename` and `rename` vs ground truth, `serverInfo`, process-tree names, clean exit; verify with a 1-run smoke on hono for both engines
- [ ] 2.2 Add phase `readiness`: the shipped rule fed from client messages, signal log, references classified before and after dependents, pull diagnostics timing, and the `tsgo+pullcap` variant; verify with a 1-run smoke on hono
- [ ] 2.3 Add phase `config`: TS 6 and TS 7 `tsc --noEmit -p` on the chosen hono and tse tsconfigs, keeping only `TS5xxx` codes and wall time; verify the output names each tsconfig and both TS versions
- [ ] 2.4 Add phase `ts7`: build `spikes/.cache/s4-ts7-ws` with the UTF-16 file, run definition, references, prepareRename, rename and hover on both engines, check UTF-16 columns, save raw and parsed capabilities and their differences, and the `du` sizes; verify with one full run of the phase
- [ ] 2.5 Add phase `all` and a summary per phase (medians, totals, the "works unchanged" verdict); add the run lines to `spikes/README.md`

## 3. Run

- [ ] 3.1 Run `bun spikes/s4-tsgo.ts all 5` with nothing else heavy running; verify `spikes/results/s4-bakeoff.json`, `s4-readiness.json`, `s4-config.json` and `s4-ts7.json` exist and each has ts-ls and tsgo data for every repo
- [ ] 3.2 Check by hand every missing or extra reference that tsgo reports and ts-ls does not (open the file at that line); note in the result whether it is a tsgo bug, a ground-truth gap, or a doc-comment extra
- [ ] 3.3 Verify the results hold no private data: `rg -i "/Users/|/home/|gmail|@[a-z0-9-]+\.(com|org|net)" spikes/results/s4-*.json` finds nothing

## 4. Record

- [ ] 4.1 Write a "Spike S4 result (<date>)" block into C3 of `docs/project-context.md`, in the shape of A4's S1 result: setup and versions, cold start, RSS, correctness with and without dependents, readiness signals and the "A5 rule unchanged" verdict, TS 6 and TS 7 workspace behaviour, UTF-16 and capability quirks; verify every number matches the JSON
- [ ] 4.2 In the same block, write the proposed rule for the v0.3 `tsgo` engine (from the design's decision aids) and one line against the C2 daemon reopen trigger ("tsgo halves RSS vs ts-ls: yes/no, X vs Y"); if the numbers suggest moving the engine into v0.2, write it only as a recommendation for the user and do not change C2, C6, C8, A4, A5 or §1
- [ ] 4.3 Run `bun run check` and confirm it passes; run `npm pack --dry-run --json --ignore-scripts` and confirm it matches the baseline; confirm `git diff --stat main -- src` is empty
- [ ] 4.4 Before the first push, scan the whole diff except this change's own plan files (they hold the scan pattern): `git diff main -- . ':!openspec/changes/tsgo-spike' | rg -i "/Users/|/home/|gmail|@[a-z0-9-]+\.(com|org|net)"` finds nothing; fix and re-scan if it does
