---
name: groot
description: Use groot LSP tools (outline, symbol_brief, lsp_workspace_symbol, lsp_references, lsp_rename, lsp_move_file, lsp_fix_imports, lsp_diagnostics, lsp_definition, lsp_hover) for TypeScript, JavaScript, Python and Java navigation and renames in medium and large repos.
---

- Use groot tools instead of grep or Read on medium and large repos: path aliases, barrel re-exports, overloaded names, multi-file renames.
- Address a symbol with file + line + symbol; no exact column needed.
- To see what a large file holds, call outline before Read; depth: 1 gives the top level only.
- To read a function or class, call lsp_definition with body: true instead of Read (kind: type or implementation).
- To learn what a symbol is and who uses it, call symbol_brief instead of definition + hover + references; body: true adds the source.
- To find a symbol by name without a file, call lsp_workspace_symbol.
- To find who calls X or where X is used, call lsp_references: every use with its enclosing function in one call. grep needs extra reads and can drop lines.
- To rename, call lsp_rename (dryRun: true previews) instead of Read + Edit.
- To move or rename a file, call lsp_move_file instead of mv: it updates the imports.
- After moving or deleting code, call lsp_fix_imports with the files.
- After edits, call lsp_diagnostics with the changed files.
- If a call is slow or fails, call groot_status.
