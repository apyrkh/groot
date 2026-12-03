## Why

Most TypeScript workspaces are still on TS 6, so they get `typescript-language-server` (ts-ls), while S4 (C3) showed tsgo starts about 10x faster, uses less memory and missed 0 references on hono and typescript-eslint. D7 item 4 asks to make tsgo the default for TS 6 workspaces too, but only after a spike answers the open questions: Linux, where the binary comes from, tool parity, TS 7-only diagnostics and the way back.

## What Changes

The change has two phases with a gate between them.

**Phase 1: spike S9 (no product code).**

- New spike script `spikes/s9-tsgo-default.ts` with results in `spikes/results/s9-*.json`. It runs tsgo (TS 7 from the repo's dev dependency) on TS 6 workspaces: the two TS fixtures, hono and typescript-eslint.
- It gives a pass or fail answer for each question (Q1-Q5 in design.md): Linux, binary source and install size, tool parity (`lsp_rename`, `lsp_move_file`, the read tools, and the requests that `code-actions` and `move-symbol-spike` need), diagnostics against the project's own `tsc`, and TS 6 configs that TS 7 does not accept.
- It measures cold start and RSS on hono and typescript-eslint for both engines, on macOS and Linux, and the cost of a second server for diagnostics.
- The result goes into `docs/project-context.md` as "Spike S9 result" in D7, with the gate verdict. Then work stops for the user.

**Phase 2: the switch (only if the gate passes and the user agrees).**

- `GROOT_TS_ENGINE` unset on a TS 6 workspace: tsgo, then ts-ls as the fallback (today: ts-ls only).
- The tsgo binary for a TS 6 workspace comes from a bundled TypeScript 7 (recommended option; it needs the user, see design.md D2). Project first stays: the override, the workspace TS 7, a TS 7 `tsc` on `PATH`, then the bundled one.
- `lsp_diagnostics` on a TS 6 workspace is never served by tsgo. It comes from ts-ls with the workspace TypeScript 6, started only when diagnostics are asked for. So the agent never gets an error that the project's own `tsc` does not report.
- A tool that failed parity in phase 1 uses the same ts-ls diagnostics server for its calls on TS 6 workspaces. If `lsp_rename` or `lsp_move_file` fails, there is no phase 2.
- A root whose TS 6 config TS 7 does not accept uses ts-ls for the whole root (if phase 1 shows this can be detected).
- `GROOT_TS_ENGINE=ts-ls` stays the way back. The fallback to ts-ls on a failed start stays.
- §1 "Default TS engine" row, README Configuration and `docs/BENCHMARKS.md` limits are updated.

If the gate fails, phase 2 is dropped: the specs below are reduced to the S9 record, the default does not change, and `GROOT_TS_ENGINE=tsgo` stays the opt-in.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `engine-spikes`: S9 is recorded in D7 with a verdict per question (phase 1).
- `ts-provider`: engine choice on TS 6 workspaces, tsgo binary resolution with a bundled TS 7, and diagnostics from the workspace TypeScript on TS 6 workspaces (phase 2).

## Impact

- Phase 1: `spikes/` only (script, results, README line) and `docs/project-context.md` (S9 block). No change to `src/`, to root dependencies or to the packed file list.
- Phase 2: `src/providers/ts/` (engine choice, tsgo binary resolution, the per-call engine for diagnostics), the registry and supervisor code that today keep one server per root and provider (a second, lazy server per root for diagnostics), `package.json` (a pinned TS 7 alias, if the user agrees), tests (ts-ls tool tests pin ts-ls; tsgo tool tests also run on the TS 6 fixtures), CI, README, §1, `docs/BENCHMARKS.md`.
- Install size: about +30 MB per platform for a bundled TS 7 (3.5 MB package plus a 26 MB native binary on macOS arm64; Linux is measured in S9). The bundled TS 6 and ts-ls stay, since diagnostics, the fallback and the way back need them.
