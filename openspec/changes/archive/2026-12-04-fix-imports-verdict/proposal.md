## Why

D8 item 3 asks whether `lsp_fix_imports` earns its place. The rule the user agreed in D8: if it does not save turns or get called, remove the tool and get its 94 schema tokens back. The data:

- D7 A/B `vue-fix-imports` (built for this tool): agents called it 5 of 5 times and it saved nothing (7 to 8 turns, same cost, same 5/5 pass rate).
- D8 item 1 A/B runs (`hono-rename`, `hono-move-url`, 18 runs): agents called it on their own 0 times.
- No dogfood use on record.

Verdict (product owner): remove the tool.

## What Changes

- **BREAKING**: remove the tool `lsp_fix_imports` (11 tools become 10).
- Remove what only it used: its formatter, the provider fields `importFixModule` and `importKeywords`, `EngineSetup.beforeEdits`, `ServerHandle.withFileStyle`, the TS format helpers, the ts-ls per-file `formattingOptions` answer, the code action capability parsing and client capability, and the tests and goldens.
- Remove its line from the guide, the instructions block, the skill files, the README and `CLAUDE.md`. The guide and block budgets do not grow.
- Keep the bench record (task `vue-fix-imports`, results, `docs/BENCHMARKS.md`), the spikes, and everything `lsp_diagnostics` needs on a TS 6 workspace.

## Impact

- Specs: `import-fixes` removed; `agent-guide`, `lsp-lifecycle` and `benchmark` revised.
- Code: `src/tools`, `src/providers`, `src/lsp`, `src/guide.ts`, tests, docs.
