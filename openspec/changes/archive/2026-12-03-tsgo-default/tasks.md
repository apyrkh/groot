## 1. Phase 1: spike S9 (no change to `src/` or root dependencies)

- [x] 1.1 Add `spikes/s9-tsgo-default.ts` (reuse `spikes/lib/` and the S4 phases; tsgo from the repo's `typescript@7` via `GROOT_TS_ENGINE=tsgo` + `GROOT_TS_SERVER_PATH`) and a Run line in `spikes/README.md`; verify `bun run verify` passes and `npm pack --dry-run` lists the same files as `spikes/results/npm-pack-baseline.json`
- [x] 1.2 Q1 Linux: run the S4 bakeoff and readiness phases for both engines on hono and typescript-eslint on Linux (temporary CI job in a draft PR, or a local Linux container if no push is allowed), 5 cold runs; verify `spikes/results/s9-linux.json` exists with ts-ls baselines and per-run missing refs, rename = refs and ready time
- [x] 1.3 Q2 binary and size: pack with a local, uncommitted `typescript-7` alias, install through `npx` and `bunx` with an empty HOME on macOS and Linux; verify `s9-install.json` has the size before and after and whether the native binary was found under each runner; revert the package.json edit (`git diff package.json` is empty)
- [x] 1.4 Q3 tool parity: run the TS golden tool scenarios on the TS 6 `single` and `monorepo` fixtures with both engines, and `lsp_rename` plus one `lsp_move_file` on hono; probe `textDocument/codeAction` (organize, add missing, remove unused imports) and the move-to-file refactor on both engines; verify `s9-parity.json` lists each tool or request with same / different (checked by hand) / not served
- [x] 1.5 Q4 diagnostics: compare tsgo pull diagnostics with the workspace `tsc --noEmit -p` (TS 6) on the S4 config set, and measure RSS of tsgo + a diagnostics-only ts-ls and the first diagnostics call time against ts-ls alone; verify `s9-diagnostics.json` has the per-config code diff and the cost numbers
- [x] 1.6 Q5 configs: add a spike fixture with TS 6-deprecated options (`baseUrl` with bare imports, `moduleResolution: node10`); verify `s9-config.json` says whether tsgo answers references correctly and, if not, which signal groot could read
- [x] 1.7 Measures: cold start and RSS on hono and typescript-eslint for both engines on macOS (Linux is in 1.2); verify they are in `s9-bakeoff.json`
- [x] 1.8 Write "Spike S9 result" into D7 of `docs/project-context.md`: numbers, one verdict per question, the gate verdict by design.md decision 2; scan the diff for `/Users/` and email patterns (none); commit and stop for the user. Verify §1 is unchanged and `bun run verify` passes
- [x] 1.9 Stop every server process the spike started (`pgrep -fl 'tsserver|typescript-language-server|tsgo|tsc --lsp'` shows none of them)

## 2. Gate

- [x] 2.1 The S9 gate passed and the product owner said "go" for phase 2 (decisions in design.md, "Decisions without the user")
- [x] 2.2 design.md decisions 3-6 fixed for phase 2 (diagnostics entry, config guard, tests); `openspec validate tsgo-default --strict` passes

## 3. Phase 2: the switch

- [x] 3.1 Add the pinned `typescript-7` alias dependency and resolve the bundled tsgo binary after `PATH` in `findTsgo`; verify a ts-provider test finds the bundled binary on a TS 6 root and the status detail says `(bundled)`
- [x] 3.2 Default choice `[tsgo, ts-ls]` on every root without an override; verify ts-provider tests for TS 6, TS 7, override and `GROOT_TS_ENGINE=ts-ls` (only ts-ls)
- [x] 3.3 Diagnostics entry: `LanguageProvider.diagnosticsEngines`, the purpose in the registry key and `ctx.server(file, { purpose })`, the supervisor engines option, `lsp_diagnostics` asks with the purpose; verify fake-server registry tests (lazy start, idle stop, budget count, undefined uses the main server) and a real TS 6 test (a TS 7-only error is not reported; no second server without `lsp_diagnostics`)
- [x] 3.4 Status: the purpose after the engine on the diagnostics line; verify a formatter golden and a real status test with both lines
- [x] 3.5 Config guard: `onNotification` sees pushes for unopened files and may return a reason, `checkStart` after `initialize`, the supervisor switch to the next engine; tsgo implements both for `TS5102`/`TS5108`/`TS5090`; verify fake-server tests (fallback at start with one warning line, switch later with one info line) and a real tsgo test on a `baseUrl` fixture (ts-ls answers, correct references)
- [x] 3.6 Tests: pin `engine: "ts-ls"` for the existing TS 6 tool tests through one helper (ts-ls goldens unchanged); verify `bun run verify` passes and `git diff test/tools/golden` shows no changed ts-ls golden
- [x] 3.7 `lsp_fix_imports` (if the `code-actions` item is on main): it asks with the diagnostics purpose for the whole call; verify a TS 6 test where its errors and edits come from ts-ls. Also: tsgo keeps the file's import style (design.md, option (a)); verify a TS 7 test with a 2-space and a 4-space file
- [x] 3.8 Docs: §1 "Default TS engine" row (dated), README Configuration line (tsgo default, diagnostics from the workspace TypeScript, `GROOT_TS_ENGINE=ts-ls` as the way back), `docs/BENCHMARKS.md` limits, the install size in `docs/project-context.md`; verify no other §1 row changed
- [x] 3.9 Measure after the build: cold start and RSS on hono and typescript-eslint with the new default, one groot session with a diagnostics call, and the installed size of a packed tarball through `npx` and `bunx`; verify the numbers are in the S9 block
