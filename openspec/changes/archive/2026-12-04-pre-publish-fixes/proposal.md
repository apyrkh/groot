## Why

The 0.7.0 release review found that with tsgo (the default engine), in a monorepo with no root `tsconfig.json`, a search by name saw only the project of the one file the warm-up opened. So `groot rename makeWidget makeGadget` in a repo where `pkg-00` and `pkg-09` both declare `makeWidget` renamed the one in `pkg-00` and listed `pkg-09` as a text mention, with exit 0: groot picked one of two matches and wrote. The spec said tsgo "searches the whole workspace once one file is open"; that holds only when a root config references the packages. 0.6.0 had the same gap in `lsp_workspace_symbol` (checked with `groot-mcp@0.6.0`). A rename from a file and line (both MCP tools and the shell) was already right: the dependents step opens the importers, so an import in another package (relative path, workspace link or `paths` alias) is renamed.

## What Changes

- **TS provider (tsgo):** the tsgo engine sets a new engine flag, `workspaceSymbolQueryProjects`: its `workspace/symbol` searches only loaded projects, and it loads some on its own (those a root config references), so groot cannot tell which are loaded.
- **Workspace warm-up (core):** for such an engine, the warm-up reads the source files of the projects that have no open document and opens, in each project that holds the query text (any case), the first file that holds it; at most 16 per call and never past the open-file limit, as for `workspaceSymbolPerProject`. A project with no file that holds the query cannot declare the name, so it is not loaded. When projects that hold the query stay unloaded, the answer has the usual `(searched … of … projects; …)` note and the exact-name list is marked cut, so the shell lists the matches and never runs or writes.
- Engines without the flag (ts-ls, vtsls, basedpyright, jdtls) behave as before. All goldens are unchanged.
- **Shell:** a rename refused because more packages import the name than one run loads says that nothing was written and that a repeat does not get further, and names `--dry-run` and `lsp_rename` over MCP.

## Capabilities

### Modified Capabilities

- `ts-provider`: workspace symbol search on tsgo.
- `workspace-symbol`: the project warm-up for a `workspaceSymbolQueryProjects` engine.
- `shell-command`: the wording of a rename refused because importing projects stayed unloaded.

## Impact

- Code: `src/providers/types.ts`, `src/lsp/server-handle.ts`, `src/providers/ts/engines.ts`, `src/core/workspace.ts`, `src/tools/rename.ts` (refusal data), `src/shell/` (refusal wording).
- Tests: fake-server tests for the new warm-up (under and over the cap), a real tsgo shell test on a generated monorepo with no root config (two declarations: exit 2; a rename from a file and line edits an importer in another package).
- Bench: task 29 gets a completeness note (the overload declarations; see design), and the token numbers are from a fresh run on the default engine.
