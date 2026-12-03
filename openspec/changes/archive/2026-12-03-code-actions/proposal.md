## Why

After an agent moves or deletes code, the imports are wrong: names are missing in the new place and old imports are unused. The agent fixes them by hand. It searches for the right module through path aliases and barrels, writes the lines, and runs the type check again. The language server already knows the candidates and the unused imports. This is D7 item 5 (`code-actions`), limited to import work.

## What Changes

- New tool `lsp_fix_imports`: for the files the agent names, add the missing imports the server is sure of and remove unused imports. Input: `files` (1 to 20) and `dryRun` (default false). Applied to disk like `lsp_rename`.
- Same safety rules as `lsp_rename`: it applies only the edits the server returns, with the same edit checks, the pre-write guard, the atomic write with rollback, and the sync after the write. It never runs a server command.
- No silent guess: when the server offers more than one module for a name, the tool adds none and lists the candidates (capped), so the agent picks one.
- Plain-text output by name, not by position: per file, what was added (name and module), what was removed, the names with several candidates, and how many errors are left.
- Per language (spike S12, `spikes/results/s12-code-actions.json` and `s12-code-actions-vue.json`):
  - TypeScript, `typescript-language-server` and `tsgo`: add and remove both work.
  - Python, `basedpyright`: add works; remove is not offered by the server, and the tool says so.
  - Java: not supported in this item (it needs Java-specific rules); the tool says so.
- Not built: sorting imports (`source.organizeImports`), any other code action, a general "apply a code action" tool. Sorting was dropped by the product owner (it rewrites import blocks the agent did not touch).
- Guide line and instructions block line for the new tool.
- One A/B task in `vuejs/core` (path aliases `@vue/*`, a barrel per package): fix the imports after a code move, with and without groot.

## Capabilities

### New Capabilities
- `import-fixes`: the `lsp_fix_imports` tool: input, support check, missing names and candidates, the ambiguity rule, remove unused, write and rollback, sync, output format.

### Modified Capabilities
- `agent-guide`: the guide and the instructions block name `lsp_fix_imports` (within the current token budgets).
- `lsp-lifecycle`: the initialize handshake declares the `textDocument.codeAction` client capability; the server's code action support is parsed.
- `benchmark`: a new pinned repo (`vuejs/core`) and the A/B task `vue-fix-imports`.

## Impact

- New: `src/tools/fix-imports.ts`, `src/tools/format/fix-imports.ts`, golden tests, TS and Python fixtures.
- Changed: `src/lsp/caps.ts` and `src/lsp/server-supervisor.ts` (code action capability), `src/providers/types.ts` (one optional `LanguageProvider` field), the TS and Python providers (set it), `src/tools/index.ts`, `src/guide.ts` and its generated copies, `bench/ab/` (repo, task, check, patches), `spikes/README.md`.
- No new dependency. Tool schemas stay under the 1,800-token budget.
