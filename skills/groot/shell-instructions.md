## Code navigation: `groot` (on PATH)
When you know a symbol name, use `groot` on code instead of text search:
- `groot refs <name>`: every use with its enclosing function.
- `groot def <name>`: its source only.
- `groot rename <old> <new>`: renames the symbol in every file.
- `groot mv <from> <to>`: moves a file, updates imports.
- `groot outline <file>`, `groot symbols <query>`: what a file holds, find by name.
- Exit 2: several matches; run one printed command. `groot --help` for more.
