## Context

- Spike S4 is defined in C3. The method is S1 (A4 "Spike S1 result") plus the S2 readiness checks (A7). See proposal.md for why.
- The harness exists: `spikes/lib/lsp.ts` (mini client, process-tree RSS), `spikes/lib/engines.ts` (`makeClient`, `locKeys`, `editKeys`, `diff`), `spikes/lib/groundtruth.ts` and `spikes/results/groundtruth-{hono,tse}.json` (3 symbols per repo, built with the TS 6 compiler API). `s2-variants.ts` has the dependents scan (`dependents()`) and the stable-count loop (`stableRefs()`).
- Pinned clones `spikes/.cache/hono` and `spikes/.cache/tse` are installed. Both pin TS 6 (6.0.3 and 6.0.2).
- `spikes/package.json` has `typescript7` (`npm:typescript@7.0.2`). Its `bin/tsc` is a small Node script. On Node ≥ 22.15 it calls `process.execve` and becomes the native binary from `@typescript/typescript-darwin-arm64`, so the process tree is one native process. `spikes/node_modules/.bin/tsc` points to TS 6, so it must not be used for tsgo.
- tsgo uses its own built-in TS 7. It never loads the workspace `typescript`. So "TS 6 workspace" means TS 7 semantics on a project written for TS 6.
- The shipped readiness rule is `src/lsp/readiness.ts` (`Readiness`, pure, injected clock). The shipped capability parser is `src/lsp/caps.ts` (`parseCapabilities`, pure). Both have no imports. groot's client declares `general.positionEncodings: ["utf-16"]` and no pull-diagnostics client capability (`src/lsp/server-handle.ts`). The spike client does not declare `general` yet.

## Goals / Non-Goals

**Goals:**
- Numbers for tsgo vs ts-ls from one session: cold start, RSS, correctness, readiness.
- A clear answer: does the shipped A5 readiness rule work unchanged for tsgo?
- A proposed v0.3 `tsgo` engine rule and a yes/no on "halves RSS" for the C2 trigger.

**Non-Goals:**
- No `Engine` or provider code in `src/`. No change to the default engine, §1, A4, A5 or C8.
- No vtsls runs (S1 already compared it with ts-ls).
- No new ground truth. No Linux or Windows runs. No package size installs (only `du` of what is already installed).

## Decisions

### Layout
- One script, `spikes/s4-tsgo.ts`, with phases: `bun spikes/s4-tsgo.ts <bakeoff|readiness|config|ts7|all> [runs=5] [repo,repo]`. Each phase writes its own file: `results/s4-bakeoff.json`, `s4-readiness.json`, `s4-config.json`, `s4-ts7.json`. A phase can be re-run alone.
- `spikes/lib/engines.ts`: `EngineId` gets `"tsgo"`; `makeClient("tsgo", root)` spawns `node_modules/typescript7/bin/tsc --lsp --stdio` with no `initializationOptions`. `ENGINES` stays `["ts-ls", "vtsls"]` so old scripts do not change; a new `S4_ENGINES = ["ts-ls", "tsgo"]`.
- `dependents()` and `stableRefs()` move from `s2-variants.ts` to `spikes/lib/engines.ts` and are imported by both scripts. `s2-variants.ts` behaviour does not change.
- `spikes/lib/lsp.ts` gets: `general.positionEncodings: ["utf-16"]` in `CAPABILITIES` (as in groot), an `initializeResult` field, a persistent `onNotification` listener, and `prepareRename`, `hover` and `pullDiagnostics` (`textDocument/diagnostic`) requests. These are additive; the shape of old results does not change.
- All four writers use one `saveResult(name, obj)` helper in `spikes/lib/engines.ts` that replaces the checkout path (`REPO_ROOT`, as in `s1-engine-bakeoff.ts`) with `<repo>/` and the home dir with `~`.

### Phase `bakeoff` (S1 method)
- Per repo, 5 cold runs; in each run index, ts-ls then tsgo (as S1 alternated engines).
- Per run: cold start = spawn to first correct `definition` (50 ms poll, 120 s cap); RSS after the first answer. Then for each of the 3 symbols: `references` without dependents (stable count), then open dependents (`dependents()`, cap 12 files, then wait for the shipped `Readiness`), `references` again, `prepareRename`, `rename`. Diff both reference sets and the rename edits against ground truth (doc-comment extras counted apart, as in S1). RSS after all symbols.
- Also record: `serverInfo` from `initialize` (tsgo has no `$/typescriptVersion`), the process-tree command names (to confirm execve), and whether the process tree is gone 3 s after `shutdown`.
- Summary per engine per repo: medians and the totals of missing and extra refs and edits, with and without dependents.

### Phase `readiness` (S2 method, shipped rule)
- Per repo, 5 cold runs per engine. Feed the shipped `Readiness` (quiet 500 ms, cap 15 s, like the TS provider) from the client: `noteOpen` after each `didOpen`, `onProgress` on `$/progress`, `onDiagnostics` on `publishDiagnostics` for an opened URI.
- Log with timestamps: `window/workDoneProgress/create`, `$/progress` begin/end per token, `publishDiagnostics` per opened URI, `window/logMessage` and `window/showMessage` counts by type.
- After didOpen of symbol 0's file: wait ready → record time or "cap". Then one `references` (no polling) → classify correct / incomplete / empty. Then open dependents, wait ready, `references` once more → classify. This is exactly what groot does (A5 steps 2-3).
- Pull diagnostics: if `parseCapabilities` says `pullDiagnostics`, send `textDocument/diagnostic` for the opened file right after didOpen and after ready; record the time and item count of each answer.
- One extra tsgo variant, `tsgo+pullcap`: the client also declares `textDocument.diagnostic`. It shows whether tsgo stops pushing when the client can pull. 5 runs per repo.
- **"Works unchanged"** means: in every run the rule reaches ready before the 15 s cap, and the references after dependents are complete. If it fails, record which signal is missing and the smallest rule change that would work (for example "ready = first pull diagnostics answer + 500 ms").

### Phase `config` (TS 6 workspaces)
- Run `tsc --noEmit -p <tsconfig>` with TS 6 (`node_modules/typescript`) and TS 7 (`node_modules/typescript7`) on hono `tsconfig.build.json` and `tsconfig.spec.json`, and on the tsconfigs of the 3 tse packages that hold the symbols. Record only `TS5xxx` (option and config) errors from each, their counts by code, and the wall time. TS 7-only codes are the options tsgo rejects or warns about.
- Also record config-related messages tsgo sent through LSP during the bakeoff runs (`showMessage`, `logMessage` of type error or warning, diagnostics on `tsconfig*.json` URIs).

### Phase `ts7` (TS 7 workspace, encoding, capabilities)
- Build `spikes/.cache/s4-ts7-ws` (its own copy, so S1 is not touched): the `ts7-ws` files plus `src/u.ts`, a line with an astral character and a non-ASCII letter before a call to `hello`.
- Both engines (ts-ls falls back to its bundled TS 6, see A4): `definition`, `references`, `prepareRename`, `rename`, `hover` on `hello`, and `definition` from `u.ts` at the UTF-16 column. Check that returned columns on `u.ts` equal the JS string index (UTF-16 units).
- Save the raw `capabilities` of both engines and their `parseCapabilities` output, and list the shape differences (for example `textDocumentSync` as an object, `positionEncoding`, `diagnosticProvider`, `renameProvider.prepareProvider`).
- Size: `du` of `typescript7` plus its platform package, against `typescript` 6 plus ts-ls. Reported, not decisive.

### Decision aids for C3
- **Halves RSS:** tsgo median RSS after all symbols is ≤ 50% of ts-ls on both repos.
- **Can be the default for TS 7 workspaces:** all `ts7` checks pass, and on both repos tsgo has 0 missing references and rename edits with dependents opened.
- **Can be the default for all workspaces:** the line above, plus: no TS 7-only config errors that change answers on the two repos, cold start ≤ 1.3x ts-ls, and the readiness rule works unchanged or with one small documented change.
- Otherwise tsgo is proposed as opt-in only (`GROOT_TS_ENGINE=tsgo`) for v0.3.
- If "default for all workspaces" and "halves RSS" both hold, C3 says so and recommends that the user consider moving the engine into v0.2. Nothing else is planned.

### Decisions without the user
- ts-ls is the only baseline. vtsls is not re-run: S1 showed it equal to ts-ls on these repos, and it would double the run time.
- The spike imports the shipped `Readiness` and `parseCapabilities` from `src/` (pure, no imports) instead of copying them. This tests "the A5 rule works unchanged" literally. `src/` is read, never changed.
- tsgo is spawned through `typescript7/bin/tsc` (the real `node_modules/.bin/tsc` path a TS 7 workspace has), not the platform binary directly. RSS is the whole process tree, like S1.
- Rename and RSS "after all" are measured with dependents opened, because groot always opens them before `references` and `rename` (A5 step 3). References are measured both ways.
- 5 cold runs per engine per repo in `bakeoff` and `readiness`, and 5 for `tsgo+pullcap`. "Cold" means a new server process; the OS file cache is not cleared (same as S1).
- Config check uses the TS 6 and TS 7 CLIs on the repos' own tsconfigs, not only LSP messages, because the CLI shows rejected options clearly and quickly.
- The UTF-16 check uses a small file in a spike-only workspace, not an edit of the pinned repos.
- Results are written per phase into 4 files. Server log text is not saved, only counts and short version lines, and every writer redacts the checkout path and home dir.
- The decision aids above (50% RSS, 1.3x cold start, 15 s cap, 12-file dependents cap) are my choices. They are aids for the C3 text, not locked values.
- C3 gets the result block. C2, A4, A5, §1, Part B and C8 are not edited. The Part B daemon gate update is left for `release-v0-2` (C7), when S5 data is in too.

## Risks / Trade-offs

- [tsgo sends no `$/progress` and no push diagnostics] → the shipped rule waits 15 s. This is a valid result, not a failure of the spike: record it and the smallest fix.
- [tsgo loads projects differently from tsserver (for example it follows project references by itself)] → references without dependents may be complete. Record it; it would simplify A5 step 3 for tsgo.
- [Ground truth comes from the TS 6 compiler API] → tsgo may differ on edge cases by design. Show missing and extra samples, and check each by hand before calling it a bug.
- [Timing noise] → median of 5, engines alternated per run index, one spike at a time, machine and versions recorded.
- [Results only for macOS arm64] → noted in C3; v0.3 must check Linux in CI.
- [Private data in results] → one redacting writer for all files, no raw logs, and a diff scan before the first push.
- Build deviations (recorded at apply time): (1) `npm-pack-baseline.json` predates the MIT licence commit, so `npm pack` now lists `LICENSE` as well; the other 3 files match, and this change touches nothing that npm packs. (2) A 4th readiness variant `tsgo+pullrule` was added to test the smallest fix (ready = pull diagnostics answered). (3) `bakeoff` measures references without dependents for all 3 symbols first, then opens dependents, so later symbols are not helped by earlier dependents. (4) The spike client now sends `shutdown` and `exit` without `params` because tsgo rejects `null`. (5) The `config` phase runs TS 6 and TS 7 with `--pretty false`; the typescript-eslint packages are not built, so both report project-output errors, and only the difference is read. (6) Review fix: `spikes/lib/groot-ready.ts` matched `publishDiagnostics` URIs as raw strings, so the `%40` that servers write for `@` in the checkout path hid every push for opened files. It now compares decoded paths, as groot does, and the `readiness` phase was re-run; `bakeoff` was not re-run (only ts-ls wait times were affected, answers were complete). tsgo's "no push for sources" was rechecked by hand. (7) Review fix: `versions.node` now records the real `node -v` (the old field was Bun's Node-compat version; the committed JSON keeps it and C3 names the real 24.18.1), the size check builds the platform package name from `platform()`/`arch()`, and `tsgo+pullrule` fails loudly when the server has no `diagnosticProvider`. (8) v0.3 note: tsgo rejects `shutdown` with `params: null`; groot sends no params (`src/lsp/server-handle.ts:334`, `:337`; `src/lsp/client.ts:80`, `:99`; `src/lsp/framing.ts:8`).
