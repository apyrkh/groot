## Code navigation (groot MCP)

When the groot tools are present, use them on code instead of text search:
- `lsp_references`: who calls X, where X is used. Every use with its enclosing function, in one call.
- `lsp_rename`: rename a symbol. Edits only the real symbol and lists the text mentions it left.
- `lsp_move_file`: move or rename a file. Updates every import and lists the text mentions it left.
- `lsp_definition` with `body: true`: read one function or class.
- `outline`: what a large file holds.
- `lsp_diagnostics`: after edits, with the changed files.
