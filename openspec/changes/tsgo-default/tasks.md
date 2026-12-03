BLOCKED (phase 2 only; phase 1 can start on "go"): phase 2 changes two things the user owns. (1) The §1 "Default TS engine" row: today ts-ls is the default for TS 6 workspaces; phase 2 makes it tsgo. (2) A new runtime dependency, a pinned TypeScript 7 alias (`typescript-7`), adds about +30 MB per platform to the install (3.5 MB package + 26 MB native binary on macOS arm64; Linux is measured in S9). Recommendation: approve phase 1 now; decide both after reading the S9 block, and accept the bundle (option A in design.md decision 4) if the gate passes, since without it TS 6 workspaces cannot get tsgo. Also: may this branch push a draft pull request for the Linux x64 run (design.md Open Questions)? Recommended: yes.

## 1. Phase 1: spike S9 (no change to `src/` or root dependencies)

- [ ] 1.1 Add `spikes/s9-tsgo-default.ts` (reuse `spikes/lib/` and the S4 phases; tsgo from the repo's `typescript@7` via `GROOT_TS_ENGINE=tsgo` + `GROOT_TS_SERVER_PATH`) and a Run line in `spikes/README.md`; verify `bun run verify` passes and `npm pack --dry-run` lists the same files as `spikes/results/npm-pack-baseline.json`
- [ ] 1.2 Q1 Linux: run the S4 bakeoff and readiness phases for both engines on hono and typescript-eslint on Linux (temporary CI job in a draft PR, or a local Linux container if no push is allowed), 5 cold runs; verify `spikes/results/s9-linux.json` exists with ts-ls baselines and per-run missing refs, rename = refs and ready time
- [ ] 1.3 Q2 binary and size: pack with a local, uncommitted `typescript-7` alias, install through `npx` and `bunx` with an empty HOME on macOS and Linux; verify `s9-install.json` has the size before and after and whether the native binary was found under each runner; revert the package.json edit (`git diff package.json` is empty)
- [ ] 1.4 Q3 tool parity: run the TS golden tool scenarios on the TS 6 `single` and `monorepo` fixtures with both engines, and `lsp_rename` plus one `lsp_move_file` on hono; probe `textDocument/codeAction` (organize, add missing, remove unused imports) and the move-to-file refactor on both engines; verify `s9-parity.json` lists each tool or request with same / different (checked by hand) / not served
- [ ] 1.5 Q4 diagnostics: compare tsgo pull diagnostics with the workspace `tsc --noEmit -p` (TS 6) on the S4 config set, and measure RSS of tsgo + a diagnostics-only ts-ls and the first diagnostics call time against ts-ls alone; verify `s9-diagnostics.json` has the per-config code diff and the cost numbers
- [ ] 1.6 Q5 configs: add a spike fixture with TS 6-deprecated options (`baseUrl` with bare imports, `moduleResolution: node10`); verify `s9-config.json` says whether tsgo answers references correctly and, if not, which signal groot could read
- [ ] 1.7 Measures: cold start and RSS on hono and typescript-eslint for both engines on macOS (Linux is in 1.2); verify they are in `s9-bakeoff.json`
- [ ] 1.8 Write "Spike S9 result" into D7 of `docs/project-context.md`: numbers, one verdict per question, the gate verdict by design.md decision 2; scan the diff for `/Users/` and email patterns (none); commit and stop for the user. Verify §1 is unchanged and `bun run verify` passes
- [ ] 1.9 Stop every server process the spike started (`pgrep -fl 'tsserver|typescript-language-server|tsgo|tsc --lsp'` shows none of them)

## 2. Gate

- [ ] 2.1 The user reads S9 and says "go" or "no". On "no", or if the gate failed: run `openspec-update-change` to remove the ts-provider delta and section 3, and ship the spike only. Verify `openspec validate tsgo-default` passes after the update
- [ ] 2.2 On "go": update design.md decision 3 with the final registry shape and the list of tools that S9 routes to ts-ls; verify tasks in section 3 match it

## 3. Phase 2: the switch (only after 2.2)

- [ ] 3.1 Add the pinned `typescript-7` alias dependency and resolve the bundled tsgo binary after `PATH` in `findTsgo`; verify a ts-provider test finds the bundled binary on a TS 6 root and `groot_status` shows `(bundled)`
- [ ] 3.2 Default choice: `[tsgo, ts-ls]` on every root without an override, ts-ls only for a root with a config TS 7 does not accept (if S9 found a signal); verify ts-provider tests for TS 6, TS 7, override, `GROOT_TS_ENGINE=ts-ls` (no tsgo process) and the config case
- [ ] 3.3 Diagnostics on a TS 6 root: the provider names ts-ls (workspace TS 6) as the engine for diagnostics and for any tool S9 routed; core starts it lazily and counts it in the server budget; verify tests: TS 7-only error not reported, no second server without `lsp_diagnostics`, status lists both servers
- [ ] 3.4 Tests: pin `engine: "ts-ls"` for the existing TS 6 tool tests through one helper (ts-ls goldens unchanged), run `test/tools/tsgo.test.ts` also on the TS 6 fixtures; verify `bun run verify` passes and `git diff test/tools/golden` shows no changed ts-ls golden
- [ ] 3.5 Remove the temporary S9 CI job if one was added; verify CI (ubuntu, Node 22 and 24 e2e, packed tarball smoke) is green
- [ ] 3.6 Docs: §1 "Default TS engine" row, README Configuration line (tsgo default, diagnostics from the workspace TypeScript, `GROOT_TS_ENGINE=ts-ls` as the way back), `docs/BENCHMARKS.md` limits; verify no other §1 row changed
- [ ] 3.7 Measure after the switch: cold start and RSS on hono and typescript-eslint with the built package, default engine vs `GROOT_TS_ENGINE=ts-ls`; verify the numbers are in the S9 block and match the phase 1 ones within noise
