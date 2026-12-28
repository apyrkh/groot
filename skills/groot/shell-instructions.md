## Code navigation: `groot` (on PATH)
`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). It finds the place in code and gives exact line ranges, in subagents too. It replaces these guesses:
- `cat a.ts` to find one function → `groot outline a.ts`, then read the lines it names
- `rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) → `groot def X`
- `rg "^export" a.ts` → `groot outline a.ts --exports` (several files: `src/*.ts`)
- `rg "it\(|test\(" a.test.ts` → `groot outline a.test.ts`
- `rg X src` for the uses of a symbol → `groot refs X`
Every answer has line ranges: read exactly those lines (`sed -n 40,80p a.ts`), not the whole file.
Before you change or delete a function, run `groot refs <name>` and `groot refs <name> --tests`: who uses it, and which tests.
Commands:
- `groot def <name> [<name> …]` - the source of a function, class or type; `--no-body`: only where; `--type`: a value's type
- `groot impl <name>` - implementations of an interface or a method
- `groot at <file>:<line>` - the function, member or test around a line (a window in a long one)
- `groot grep <pattern> [<path> …]` - text search; hits by function, with ranges
- `groot refs <name>` - every use, with its function; `--tests`: tests that use it
- `groot brief <name>` - signature, doc line, ref count and callers; `--body` adds the source
- `groot hover <name> <file>:<line>` - type and docs of a name, also a local
- `groot outline <file> …` - symbols with line ranges, export marks, test titles; `--exports`: exports only
- `groot symbols <query>` - symbols by part of the name
- `groot check <file> …` - errors and warnings after an edit, not of importers
- `groot rename <old> <new> [--dry-run]` - rename the real symbol in every file
- `groot mv <from> <to> [--dry-run]` - move a file and update every import
- Output is capped; a cut says how to read the rest: no `| head`.
- `grep` skips tests unless `--tests`.
- Several matches: one ready command per match (exit code 2); run the right one.
- Several commands fit in one shell line: `groot def A; groot refs B`.
- `groot --help` - all options
