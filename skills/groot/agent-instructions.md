## Code navigation (groot MCP)

When groot tools are present, use them on code instead of text search:
- `lsp_references`: who calls X, where X is used. Every use and its enclosing function in one call.
- `lsp_rename`: rename a symbol. Edits only the real symbol, lists text mentions left.
- `lsp_move_file`: move or rename a file. Updates every import, lists text mentions left.
- `lsp_fix_imports`: fix imports after moving code.
- `lsp_definition` with `body: true`: read one function or class.
- `outline`: what a large file holds.
- `lsp_diagnostics`: after edits, on changed files.
