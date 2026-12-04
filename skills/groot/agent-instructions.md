## Code navigation (groot MCP)

When groot tools are present, use them on code instead of text search:
- `lsp_references`: who calls X, where X is used; every use with its enclosing function.
- `lsp_rename`: rename only the real symbol; lists text mentions left.
- `lsp_move_file`: move or rename a file; updates imports, lists text mentions left.
- `lsp_fix_imports`: fix imports after moving code.
- `lsp_definition` with `body: true`: read a function or class.
- `outline`: what a large file holds.
- `lsp_diagnostics`: after other edits (the edit tools above list new errors: no type check).
