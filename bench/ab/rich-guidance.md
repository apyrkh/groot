# Searching and reading code

- Search with ripgrep: `rg -n -w <name>` for a whole word with line numbers.
- List only the matching files with `rg -l <pattern>`; count matches per file with `rg -c`.
- Narrow a search by file type or glob: `rg -t py ...`, `rg -g '*.ts' ...`, `rg -g '!*.test.ts' ...`.
- Find files by name with `fd <pattern>`; `fd -e ts <pattern>` limits it to one extension.
- Read only the lines you need: use a line range (offset and limit), not the whole file.
- Prefer one precise search over many broad ones or many file reads.
- Before editing a name, search for every use of it, including imports and re-exports.
- After a code change, run the project's typecheck or the tests that cover the change.
