## Why

The TS 7 native server (`tsc --lsp --stdio`) lists every provider groot needs (C1), but nobody has measured its speed, memory or correctness on real repos. Two plans wait for these numbers: the v0.3 `tsgo` engine rule, and the C2 daemon reopen trigger ("S4 shows the TS 7 engine does not halve RSS or cannot become the default"). C8 item 3 (`tsgo-spike`) is spike S4 in C3.

## What Changes

- Add a third spike engine `tsgo` to the spike harness: `tsc --lsp --stdio` from the spikes' `typescript7` alias (TS 7.0.2). ts-ls stays the baseline and runs in the same session, on the same machine, with the same method.
- Add one S4 script in `spikes/` that reuses the S1 and S2 code and measures, on hono and typescript-eslint (median of 5 cold runs):
  - cold start to the first correct definition;
  - process-tree RSS after the first answer and after references + rename;
  - references and rename edits against the existing ground truth, with and without opening dependents (A5 step 3);
  - readiness signals (`$/progress`, `publishDiagnostics` timing, pull diagnostics) and whether the shipped A5 readiness rule works unchanged;
  - behaviour on TS 6 workspaces (hono and typescript-eslint pin TS 6) and on the small TS 7 workspace (`ts7-ws`): correct answers, and config options it rejects or warns about;
  - position encoding (UTF-16 on a non-ASCII line) and capability quirks, parsed with the shipped capability parser.
- Commit raw results as `spikes/results/s4-*.json`, with local paths redacted.
- Write a "Spike S4 result" block into C3 of `docs/project-context.md`: numbers, a proposed rule for the v0.3 `tsgo` engine, and a short note against the C2 daemon reopen trigger.
- If the numbers suggest moving the engine into v0.2, the spike only recommends it. The decision goes to the user.

## Capabilities

### New Capabilities

### Modified Capabilities
- `engine-spikes`: results must also cover S4 and go into C3; S4 compares against ts-ls in the same run; committed results must not hold local paths or personal data; an engine move into the current version is only a recommendation for the user.

## Impact

- New: `spikes/s4-tsgo.ts`, `spikes/results/s4-*.json`, small additions to `spikes/lib/engines.ts` (the `tsgo` engine) and `spikes/lib/lsp.ts` (pull diagnostics and position-encoding helpers), `spikes/README.md` run line.
- Changed: `docs/project-context.md` C3 (S4 result block only).
- No change to `src/`, root dependencies, `bun run check`, CI or `npm pack` contents. `spikes/package.json` already has `typescript7`.
- No accounts, secrets or publishing. The pinned repo clones already exist in `spikes/.cache/`.
