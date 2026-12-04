## Why

In a JavaScript project with no `tsconfig.json` and no `jsconfig.json`, both TS engines (tsgo and typescript-language-server) build one inferred project from the open files and the files they import. A file that imports a name but is not open is not seen. So `lsp_references` and `lsp_rename` missed plain `import { x } from './a.js'` lines in other files, and name-only lookup (`lsp_workspace_symbol`, `groot refs <name>`, `groot def <name>`) said "no symbol named" for a function in a file nothing had opened. `rename` listed the missed lines as text mentions, but it left the code broken. Recorded in `docs/project-context.md` (D9 item 3) and in the archived change `groot-shell`; the user approved the fix on 2026-12-04.

## What Changes

- **TS provider:** in a root with no `tsconfig.json` or `jsconfig.json` at all, every source file is isolated (seen only while open). Before, no file was isolated there.
- **Dependents step (core):** when the provider isolates every file of the root, the step opens every file that uses the name, bounded only by the open-file limit (48 new files), not by the 12-file cap. The cap bounds project loads; here an open adds one file. Past the limit the rest is named as `not searched`, with "too many ... search these files as text", and `rename` is refused, as today.
- **Workspace warm-up (core):** when the provider isolates every file of the root, the warm-up also opens the files whose text holds the query (any case; whole-word matches first), up to the open-file limit. When files are left out, the answer ends with a note that names their count.
- Projects with a `tsconfig.json` or `jsconfig.json` behave as before; all existing goldens are unchanged.

## Capabilities

### Modified Capabilities

- `ts-provider`: rule 2 of the isolation rules covers a root with no config.
- `lsp-lifecycle`: the dependents step, when every file is isolated.
- `workspace-symbol`: the warm-up, when every file is isolated.

## Impact

- Code: `src/providers/ts/owners.ts`, `src/core/dependents.ts`, `src/core/workspace.ts`, `src/core/tool-core.ts` (`workspaces(query)`), `src/tools/workspace-symbol.ts` and its formatter.
- Tests: new fixture `plain-js-bare` (ESM `.js`, `.mjs`, `.jsx`, CommonJS `.cjs`, no config), real-engine tests on tsgo and ts-ls, fake-server tests for both core steps.
- Docs: `docs/project-context.md` (D9 item 3).
