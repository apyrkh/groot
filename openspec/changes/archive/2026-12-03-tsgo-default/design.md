## Context

See proposal.md for why. Current state:

- Engine choice: `src/providers/ts/index.ts:75-82`. With `GROOT_TS_ENGINE` unset and no `GROOT_TS_SERVER_PATH`, the root gets `[tsgo, ts-ls]` when the workspace TypeScript is 7 or later, else `[ts-ls]`. `GROOT_TS_ENGINE=tsgo` gives `[tsgo, ts-ls]` on any root.
- tsgo binary: `findTsgo` in `src/providers/ts/engines.ts:298`. Order: override, workspace TS 7+, a TS 7+ `tsc` on `PATH`. There is no bundled TS 7, so on a normal TS 6 workspace the opt-in finds nothing and falls back to ts-ls.
- Bundled today: `typescript-6` (24 MB installed) and `typescript-language-server` (2.4 MB). The repo has `typescript@^7.0.2` as a dev dependency only: 3.5 MB package plus the 26 MB `@typescript/typescript-darwin-arm64` binary.
- One server per root and provider. `lsp_diagnostics` asks that server (`src/tools/diagnostics.ts:71`). ts-ls answers diagnostics through `typescript.tsserverRequest`; tsgo through standard pull with the disk-change scan (archived `tsgo-engine`, design 4).
- `lsp_move_file` needs `workspace/willRenameFiles` (`src/tools/move-file.ts:137`). tsgo declares it and gave the same edits as ts-ls on the fixture (archived `file-rename`).
- Linux: CI runs `bun run verify` on `ubuntu-latest`, which already includes `test/tools/tsgo.test.ts` on the TS 7 fixture copies. The S4 real-repo checks (hono, typescript-eslint) ran on macOS only.
- S4 diagnostics data: `tsc --noEmit` with TS 6.0.3 and TS 7.0.2 differed on 2 of 8 TS 6 configs (hono spec: 4 TS 7-only errors; eslint-plugin build: 4 `TS2345` became `TS2739`).
- Tool tests build the TS provider with no engine, so they follow the default. After the switch the TS 6 fixture tests would move to tsgo.

## Goals / Non-Goals

**Goals:**

- Phase 1 answers each question below with pass or fail, from data, with no change to `src/`.
- Phase 2 switches the default only where the data allows it, and every failed question has a fixed outcome.
- The agent never gets a diagnostic that the project's own `tsc` does not report.

**Non-Goals:**

- The `code-actions` tool and the move-symbol tool. Phase 1 only probes the requests they need, so items 5 and 6 know which engine can serve them.
- vtsls, the daemon, or any change to the A5 readiness rule.
- Normalising tsgo output to look like ts-ls (hover text, reference sets). Differences are recorded, as in `tsgo-engine`.

## Decisions

### 1. Phase 1: spike S9 and its questions

One script, `spikes/s9-tsgo-default.ts`, reusing `spikes/lib/` and the S4 phases. tsgo comes from the repo's `typescript@7` (`GROOT_TS_ENGINE=tsgo` with `GROOT_TS_SERVER_PATH`, which works today), so the spike needs no product code. hono and typescript-eslint stay pinned at the S1 SHAs. 5 cold runs per engine per repo, engines alternated, ts-ls as the baseline in the same session.

- **Q1. Linux.** The S4 bakeoff and readiness phases (references against the ground truth, rename edits = references, readiness by the pull rule before the cap) on Linux. Pass: 0 missing references after dependents, rename = references, ready before the cap, in every run on both repos.
- **Q2. Binary source and install size.** Install a packed tarball with a pinned `typescript-7` alias (a local, uncommitted package.json edit) through `npx` and `bunx` with an empty HOME (as `bench/smoke-install.sh`). Record the installed size before and after on macOS and Linux, and check that the native platform binary is found from the alias under both cache layouts. Pass: the binary is found on both runners and both platforms. The size is a number for the user, not a pass threshold.
- **Q3. Tool parity.** The TS tool scenarios of the golden tests on the TS 6 `single` and `monorepo` fixtures with both engines, output diffed. On hono: `lsp_rename` and `lsp_move_file` (one file move with importers) on both engines, edits compared as sets. For items 5 and 6, on both engines: `textDocument/codeAction` with the import kinds (organize imports, add missing imports, remove unused imports) and the move-to-file refactor. Record if the answer is a `WorkspaceEdit` or a command, and if the edits are the same. Pass per tool: same edits, or a difference that is checked by hand and correct.
- **Q4. Diagnostics and their cost.** For each opened file of the S4 config set (hono build and spec, 3 typescript-eslint packages), compare tsgo pull diagnostics with the workspace `tsc --noEmit -p` (TS 6). This is evidence for decision 3, not a vote on it. Then measure the cost of decision 3: RSS of tsgo plus a ts-ls that opened only the files of one `lsp_diagnostics` call, and the time of that first call, against ts-ls alone today. Pass: on both repos, the RSS of both servers together at the end of the S4 sequence is at most the RSS of ts-ls alone, and the first diagnostics call is not slower than today's first call on ts-ls.
- **Q5. TS 6 configs that TS 7 does not accept.** A small spike fixture uses options that TS 6 deprecates and TS 7 removes (for example `baseUrl` with bare `src/...` imports, `moduleResolution: node10`). Check if tsgo still answers references correctly, and if not, whether it says so in a way groot can read (a config diagnostic over LSP, or a log message). Pass: tsgo is correct there, or the problem can be detected before the first answer.
- **Q6. Way back.** No spike: `GROOT_TS_ENGINE=ts-ls` and the start fallback already exist and keep their tests in phase 2.

Measures, recorded whatever the verdict: cold start and RSS on hono and typescript-eslint for both engines on macOS and Linux, and the full tool scenario diff from Q3.

### 2. The gate and the outcome of each failed question

Phase 2 starts only when the user says "go" on the S9 block. Proposed verdict rules:

- Q1 fails → the default does not change. The finding goes into the S9 block.
- Q2 fails (the binary is not found under a runner), or the user does not accept the size → the default does not change.
- Q3 fails for `lsp_rename` or `lsp_move_file` → the default does not change: these are the tools groot is for, and routing them away from tsgo removes the reason to switch.
- Q3 fails for another tool (a read tool, or a request of item 5 or 6) → that tool uses the ts-ls server of decision 3 on TS 6 workspaces. For items 5 and 6 the finding is passed on to them; they are not built here.
- Q4 cost fails → the default does not change. A switch that makes a normal session (navigate, edit, check) use more memory than today is not worth it.
- Q5 fails (wrong answers that cannot be detected) → the default does not change. If it can be detected, such a root uses ts-ls for the whole root, with one info line.

If the default does not change, phase 2 is dropped with `openspec-update-change`: the ts-provider delta is removed, the S9 block stays, and `GROOT_TS_ENGINE=tsgo` stays the opt-in.

### 3. Diagnostics on a TS 6 workspace come from the workspace TypeScript

The rule "never an error that the project's own `tsc` does not report" cannot be met by tsgo on a TS 6 workspace: S4 found TS 7-only errors on 2 of 8 configs, and S9 showed groot passing 4 of them to the agent on hono. There is no way to know which tsgo errors TS 6 would report. So when tsgo serves a root whose workspace TypeScript is below 7 (or the root has none), `lsp_diagnostics` goes to a ts-ls server with the TypeScript of today's ts-ls rule (the workspace TS 6, else the bundled TS 6).

Alternatives: filter tsgo diagnostics (not possible, the TS 6 answer is unknown); run the project's `tsc --noEmit -p` per call (exact, but checks the whole project each time, slow on the repos groot targets).

**Shape (phase 2, after S9).** One optional diagnostics server per root and provider, not a general "N servers per root" model:

- `LanguageProvider.diagnosticsEngines?(ctx, servingEngineId)`: the engines for a separate diagnostics server of this root, or undefined when the server that serves the root answers diagnostics itself. The TS provider answers `[ts-ls]` only when the serving engine is `tsgo` and the workspace TypeScript is below 7. Core keeps no language names.
- The registry key gets an optional purpose: `root \0 provider` (as today) and `root \0 provider \0 diagnostics`. `acquire(root, file, purpose)` with `diagnostics` first takes the main server (it is usually running; on a cold root it starts, which costs about 0.1 s with tsgo), asks the provider with the main server's engine id, and then returns either the main lease or the lease of the diagnostics entry. The diagnostics entry starts with the engines the provider gave (a supervisor option replaces `provider.engines`). It is a normal entry: lazy start, idle timer, server cap and memory budget, crash and restart, `groot_status`.
- Readiness of the diagnostics server is that engine's own rule (A5 for ts-ls). It opens only the files of the diagnostics call, so the wait is the ts-ls cold start (S9: about 1.3 s on the first call, then warm).
- A tool whose answer holds diagnostics asks `ctx.server(file, { purpose: "diagnostics" })` for every request of the call. Today that is `lsp_diagnostics`. A tool that needs errors and code actions from one and the same server (`lsp_fix_imports` from the `code-actions` item) asks with the same purpose for the whole call, so on a TS 6 workspace both come from ts-ls with the workspace TS 6.
- `groot_status` shows the entry as its own line with the purpose after the engine: `ts  ~/repo  typescript-language-server · diagnostics · TS 6.0.3 (workspace) · ready · ...`.

### 4. Where the tsgo binary comes from

Options for a TS 6 workspace were: **A.** bundle TS 7 as a pinned alias dependency; **B.** no bundle (tsgo only with a TS 7 `tsc` in the workspace or on `PATH`); **C.** download on first use. Chosen: **A** (see "Decisions without the user"). The tsgo binary order becomes: override, workspace TS 7+, a TS 7+ `tsc` on `PATH`, then the bundled `typescript-7` (its native platform package, found from the alias as today). The bundled TS 6 and ts-ls stay: decision 3, the fallback and `GROOT_TS_ENGINE=ts-ls` need them.

### 5. Config guard: a root whose config TS 7 does not accept uses ts-ls

S9 Q5: with a removed option, tsgo can answer wrong (0 references with `baseUrl` and bare imports), and it publishes diagnostics for the `tsconfig.json` with `TS5102`, `TS5108` or `TS5090`, 45-78 ms after it loads that project. groot reads that push:

- `EngineSetup.onNotification` also gets `textDocument/publishDiagnostics` for files groot did not open (today only other notifications). It may return a one-line reason when the engine cannot serve this root.
- `EngineSetup.checkStart?(io)` runs right after `initialize`, inside the engine fallback: tsgo opens the start file, pulls its diagnostics (this loads its project), waits for the config push (at most 500 ms after the pull answer), and closes the file. A reason makes the start fail over to the next engine with the one warning line of today. So the first call on such a root already gets ts-ls.
- A reason later (a project opened after the start) makes the supervisor switch the running server to the next engine of its list: the same steps as a crash restart (in-flight requests fail with "retry", documents are opened again), with one info line. Only tsgo's TS 5xxx removed-option codes count; an empty push or other codes do not.

### 6. Tests in phase 2

- The existing TS 6 tool tests pin `engine: "ts-ls"` through one test helper, so the ts-ls goldens do not change. The 6 tsgo differences from S9 are accepted engine differences; no assertion is loosened.
- `test/tools/tsgo.test.ts` (TS 7 copies) keeps its goldens; new tests run tsgo by default on the TS 6 fixtures: navigation and rename through tsgo, `lsp_diagnostics` through the ts-ls diagnostics server, status lists both lines.
- Unit tests with the fake server: the purpose key in the registry (lazy, idle, budget count), `diagnosticsEngines` undefined uses the main server, the config guard at start (fallback, one warning line) and later (switch, one info line).
- TS provider: default choice on a TS 6 root, bundled tsgo binary, `GROOT_TS_ENGINE=ts-ls` starts only ts-ls.
- CI runs the suite on ubuntu; the e2e Node job and the packed-tarball smoke cover the new dependency.

## Decisions without the user

- **Spike number S9.** S8 is the file-rename spike (`spikes/s8-file-rename.ts`).
- **The result goes into D7**, as "Spike S9 result", next to the item, not into C3 (C3 holds the v0.2 spikes).
- **Phase 1 uses the repo's own TS 7** through the existing opt-in and override. No product code and no dependency change in phase 1.
- **Diagnostics never come from tsgo on a TS 6 workspace** (decision 3). This follows from the item's rule and the S4 data, so the spike measures its cost instead of asking if it is needed.
- **`lsp_rename` and `lsp_move_file` are hard gates.** If tsgo cannot serve them, the default does not change (no routing of the core refactor tools).
- **The Q4 cost bar** is "not worse than ts-ls alone today" for RSS and the first diagnostics call. A bar the user can change when they read S9.
- **No new env var.** `GROOT_TS_ENGINE` keeps its values; the way back stays `ts-ls`.
- **Hover text and reference set differences** between tsgo and ts-ls are recorded, not normalised, as decided in `tsgo-engine`.
- **Product-owner decisions for phase 2 (2026-12-03, main session as product owner; the user asked to work without check-ins):**
  - **Bundle TS 7 as a pinned alias (option A).** Without it almost no TS 6 workspace gets tsgo. Cost (S9): +29,995,653 bytes installed on macOS arm64, +30,443,532 on Linux x64 (+67-68% of groot's `node_modules`), one platform package per machine. The README has no size section, so the numbers stay in `docs/project-context.md`.
  - **The §1 "Default TS engine" row changes**: the user asked for this item, and S9 passed every gate.
  - **Switch with two exceptions**, built as small as possible: diagnostics on a TS 6 workspace from ts-ls (decision 3), and the config guard (decision 5). The third S9 exception (move symbol needs ts-ls) is dropped: S11 decided that no `lsp_move_symbol` tool is built.
  - **`GROOT_TS_ENGINE=ts-ls` stays the way back**, and the fallback to ts-ls on a failed tsgo start stays. No new env var.
  - **The 6 golden differences from S9 are accepted** as engine differences. Goldens stay deterministic: tests pin the engine where needed, and no assertion is loosened.
- **One optional diagnostics server per root and provider** (decision 3), not a general multi-server model: it is the only second server any language needs now.
- **The diagnostics decision uses the engine that really serves the root**, so a tsgo start that fell back to ts-ls, or a root switched by the config guard, gets no second server.
- **`lsp_fix_imports` uses the diagnostics purpose** (task 3.7, after `code-actions` merged): its errors and its code actions come from one server, on a TS 6 workspace the ts-ls server of decision 3. The purpose keeps its name: the server is the one whose errors match the project's own checker, which is what the tool needs. One extra server per root, not two.
- **tsgo import style: option (a), built.** tsgo reads its format settings once at start, with no file, and does not ask again after `workspace/didChangeConfiguration` with no settings (probe: 5 pulls at start, 0 after). It does apply the settings carried in the notification itself. So before each code-action request of `lsp_fix_imports`, the tsgo engine (`EngineSetup.beforeEdits`) sends `workspace/didChangeConfiguration` with `typescript`, `javascript` and `js/ts` `format` = the file's indent (`indentOf`) and `semicolons` `insert` or `remove` from its import lines (`ignore` when it has none). A real tsgo test proves a 2-space no-semicolon file and a 4-space semicolon file keep their style after an add and after a remove-unused; without it tsgo wrote 4 spaces and semicolons in the 2-space file. Option (b), refusing on tsgo, was not needed.
- **Review fixes (ship review, 2026-12-03).** The style notice and its code-action request run one at a time per server (`ServerHandle.withFileStyle`): the setting is server-wide, and a parallel-call test on real tsgo wrote 4 spaces in a 2-space file once in 48 files without it. The start check fails the attempt when the process exits during it, and on its 5 s timeout it closes the start file at once (`StartCheckInput.signal`), so a late close never hits a file groot opened.
- **Config guard wait at start: at most 500 ms after the first pull answer.** S9 saw the push 15-50 ms after the pull answer; a file outside every tsconfig gets no push and costs this wait once per start.

## Risks / Trade-offs

- [Two servers per TS 6 root after the first `lsp_diagnostics`] → S9 Q4: still at or below ts-ls alone (hono 1190 vs 1720 MB, typescript-eslint 2023 vs 2076 MB); the idle timer and the server budget stop the diagnostics server when it is not used.
- [The first `lsp_diagnostics` call starts a cold ts-ls] → about 1.3 s once per root (S9), then warm.
- [A removed config option in a project opened after the start] → the running server switches to ts-ls; the call that opened that project may get one "retry" error.
- [Hover and quick info show TS 7 type text on a TS 6 project] → not an error; recorded in S9 and in the README line for tsgo.
- [`lsp_fix_imports` (item 5) works from errors and code actions] → it uses the diagnostics purpose for the whole call (decision 3), so both come from one server with the workspace TypeScript.
- [The bundled TS 7 gets old while workspaces move on] → project first still wins; the bundle is updated with groot releases.

## Migration Plan

Phase 2 only. A TS 6 workspace that used ts-ls gets tsgo after the update; `GROOT_TS_ENGINE=ts-ls` restores the old behaviour. The README says this in one line.

## Open Questions

None. The Linux run happened in a temporary CI job of draft PR #63 (ubuntu x64), removed again from the branch.
