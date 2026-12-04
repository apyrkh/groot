## Context

`lsp_fix_imports` came in #67 (D7 item 5) and was extended in #63 (tsgo routing and tsgo style notice). The D8 rule decides by data, see proposal.md.

## Decisions without the user

- Remove the whole tool, not only its README claim: it costs 94 schema tokens in every session and has no measured value.
- Remove only what no other code uses. Each field and helper gets a usage search before it is deleted.
- Keep the diagnostics server (purpose `diagnostics`), the registry purpose, the status line and the config guard: `lsp_diagnostics` needs them on a workspace below TypeScript 7. Only the sentence in the `ts-provider` and `server-status` specs that names `lsp_fix_imports` would change, and there is none, so those two specs get no delta.
- Bench history stays: task `vue-fix-imports`, `bench/results/ab-imports.json`, `docs/BENCHMARKS.md` "Import fixes". The task is marked historical in the `benchmark` spec and in a comment. The `imports` campaign stays runnable (the harness does not need the tool; the groot arm just has no such tool).
- Spikes stay as they are and must still type-check.
- The freed guide and instructions tokens stay free.
- `workspace/configuration` stays as `(section, scopeUri)` returning a value or promise if restoring the old shape is not a small clean change (decided in the apply step, see tasks).
- A MODIFIED block cannot drop a scenario, so `lsp-lifecycle` removes "Initialize handshake" and adds "Initialize handshake and capabilities" without the code action parts.
