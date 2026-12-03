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

The rule "never an error that the project's own `tsc` does not report" cannot be met by tsgo on a TS 6 workspace: S4 already found TS 7-only errors on 2 of 8 configs, and there is no way to know which tsgo errors TS 6 would report. So when tsgo serves a root whose workspace TypeScript is below 7, `lsp_diagnostics` goes to a ts-ls server with the workspace TS 6 (the TS 6 resolution rule of today). That server starts at the first `lsp_diagnostics` call, opens only the files that calls need, and counts in the server budget like any server.

Alternatives:

- Filter tsgo diagnostics: not possible, the TS 6 answer is unknown.
- Run the project's `tsc --noEmit -p` per call: exact, but checks the whole project each time, which is slow on the medium and large repos groot targets.
- Do not switch at all: that is the outcome if Q4 fails.

The provider decides this, not core: the provider gives, per root, the engine for a call kind ("diagnostics" or the default). Core keeps no language names. The exact shape (a second entry in the registry per root and provider, keyed by the engine) is fixed in phase 2 after S9, with `openspec-update-change` if it changes the tasks.

### 4. Where the tsgo binary comes from (needs the user)

Options for a TS 6 workspace:

- **A. Bundle TS 7** as a pinned alias dependency (`typescript-7: npm:typescript@7.x`), like `typescript-6` today. npm and bun install only the platform package for the machine. About +30 MB (3.5 MB + 26 MB on macOS arm64). Recommended: it keeps "zero-config for TS/JS" and the "project first, then bundled" rule of §1 as they are.
- **B. No bundle.** tsgo only when a TS 7 `tsc` is in the workspace or on `PATH`. No size cost, but almost no TS 6 workspace would get tsgo, so the default would not really change.
- **C. Download on first use** into a cache. No install cost, but a network fetch at run time, a new cache to manage, and a slow first call. Not recommended.

The bundled TS 6 and ts-ls stay in every option: decision 3, the fallback and `GROOT_TS_ENGINE=ts-ls` need them.

### 5. Tests in phase 2

- The existing TS 6 tool tests pin `engine: "ts-ls"` through one test helper, so the ts-ls goldens do not change.
- `test/tools/tsgo.test.ts` also runs on the TS 6 fixtures with the default engine. Its outputs should equal the TS 7 copies' `tsgo-*` goldens; diagnostics there come from ts-ls and use the ts-ls goldens.
- New tests: the default choice on a TS 6 root, the bundled tsgo binary, diagnostics on a TS 6 root never come from tsgo, `GROOT_TS_ENGINE=ts-ls` on a TS 6 root starts only ts-ls.
- CI already runs the suite on ubuntu; the e2e Node job covers the packed tarball with the new dependency.

## Decisions without the user

- **Spike number S9.** S8 is the file-rename spike (`spikes/s8-file-rename.ts`).
- **The result goes into D7**, as "Spike S9 result", next to the item, not into C3 (C3 holds the v0.2 spikes).
- **Phase 1 uses the repo's own TS 7** through the existing opt-in and override. No product code and no dependency change in phase 1.
- **Diagnostics never come from tsgo on a TS 6 workspace** (decision 3). This follows from the item's rule and the S4 data, so the spike measures its cost instead of asking if it is needed.
- **`lsp_rename` and `lsp_move_file` are hard gates.** If tsgo cannot serve them, the default does not change (no routing of the core refactor tools).
- **The Q4 cost bar** is "not worse than ts-ls alone today" for RSS and the first diagnostics call. A bar the user can change when they read S9.
- **No new env var.** `GROOT_TS_ENGINE` keeps its values; the way back stays `ts-ls`.
- **Hover text and reference set differences** between tsgo and ts-ls are recorded, not normalised, as decided in `tsgo-engine`.

## Risks / Trade-offs

- [Two servers per TS 6 root after the first `lsp_diagnostics`] → Q4 measures it; the server budget can stop the idle one; if the cost is too high, there is no switch.
- [Hover and quick info show TS 7 type text on a TS 6 project] → not an error; recorded in S9 and in the README line for tsgo.
- [Item 5 "add missing imports" works from the engine's diagnostics] → noted for item 5: on a TS 6 workspace it should follow decision 3 if S9 shows the sets differ.
- [Linux run on one CPU type only] → x64 on GitHub Actions is the main target (see Open Questions); arm64 Linux in a local container is extra.
- [The bundled TS 7 gets old while workspaces move on] → project first still wins; the bundle is updated with groot releases.

## Migration Plan

Phase 2 only. A TS 6 workspace that used ts-ls gets tsgo after the update; `GROOT_TS_ENGINE=ts-ls` restores the old behaviour. The README says this in one line.

## Open Questions

- **Install size and the bundled TS 7 (decision 4)** are for the user. See `BLOCKED` in tasks.md.
- **Where the Linux run happens.** Recommended: a temporary CI job in this branch's draft pull request (ubuntu x64), removed before ship. That needs a push before phase 2. If the user does not want a push yet, the run happens in a local Linux container (arm64) and the x64 run waits for the phase 2 pull request.
