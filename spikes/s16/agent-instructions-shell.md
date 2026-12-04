## Code navigation: `groot` (on PATH)
When you know a symbol name, use `groot` instead of `rg`/`cat` on code:
- `groot refs <name>`: every use with its enclosing function. `groot def <name>`: its source, not the whole file.
- `groot rename <old> <new>`: renames the real symbol in every file. Also `groot outline <file>`, `groot symbols <query>`.
- Several matches: groot prints one ready command per match; run the right one. `groot --help` for more.
