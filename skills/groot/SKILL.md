---
name: groot
description: Use groot LSP tools (outline, symbol_brief, lsp_workspace_symbol, lsp_references, lsp_rename, lsp_diagnostics, lsp_definition, lsp_hover) for TypeScript, JavaScript, Python and Java navigation and renames in medium and large repos.
---

- Use groot tools instead of grep or Read on medium and large repos: path aliases, barrel re-exports, overloaded names, multi-file renames. On tiny repos rg and tsc are fine.
- Address a symbol with file + line + symbol. No exact column needed.
- To see what a large file holds, call outline before Read; use depth: 1 for the top level only.
- To learn what a symbol is and who uses it, call symbol_brief instead of definition + hover + references.
- To find a symbol by name when you have no file, call lsp_workspace_symbol.
- lsp_definition takes kind: type (type of a value) or implementation (classes of an interface).
- lsp_references pages with limit and offset. It shows source lines for 10 refs or fewer in total; pass snippets: true or false to force them on or off.
- To rename, call lsp_rename (dryRun: true to preview) instead of Read + Edit.
- After edits, call lsp_diagnostics with the files you changed.
- If a call is slow or fails, call groot_status.
