## Why

The core can resolve a position, sync documents and talk to the language server, but no tool exists yet. Build-order item 5 adds the three read tools: `lsp_definition`, `lsp_hover` and `lsp_references`. They are the first tools an agent can call and the first test of the "fewest tokens per answer" goal.

## What Changes

- Three tools in a new `src/tools/` folder, each declared once with an argument table that spreads `positionArgs`.
- One pure formatter per tool (LSP result to plain text), locked by golden tests.
- `lsp_references` opens dependent projects before the request, so cross-package results are complete. It pages with `limit`/`offset`, and supports `includeDeclaration` and `snippets`.
- `ToolContext` gets two small helpers: `readText(path)` and `fromFileUri(uri)`, so tools stay free of runtime APIs.
- The CLI passes the three tools to the core. `tools/list` now shows them, with schemas derived from the argument table.
- A readiness decision for `definition` and `hover` (the open question from `lsp-core`), measured on both fixtures.

## Capabilities

### New Capabilities
- `read-tools`: the contract of `lsp_definition`, `lsp_hover` and `lsp_references`: inputs, output formats, truncation, notes and errors.

### Modified Capabilities
- `mcp-server`: `tools/list` returns the three read tools instead of an empty list.

## Impact

- New: `src/tools/*`, `test/tools/*`, golden files.
- Changed: `src/cli.ts`, `src/core/tool-core.ts` (two helpers), e2e tests.
- No new dependencies. No change of the package contents.
