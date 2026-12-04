## Code navigation: `groot` (on PATH)
`groot`: TypeScript and JavaScript code navigation by a real language server. Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.
- `groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)
- `groot def <name> --no-body` - only where it is defined
- `groot def <name> <name> …` - several definitions in one call
- `groot at <file>:<line>` - the function or class member around a line, after an `rg` hit or a stack trace (instead of `sed -n`)
- `groot grep <pattern> [path]` - text search; every hit shown under its enclosing function with the line range (instead of `rg -n` + `sed -n`)
- `groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)
- `groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places
- `groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only
- `groot symbols <query>` - find symbols by a part of the name
- `groot rename <old> <new> --dry-run` - preview a rename in every file
- `groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)
- `groot mv <from> <to> --dry-run` - preview a file move
- `groot mv <from> <to>` - move a file and update every import (instead of `git mv`)
- Several matches: groot prints one ready command per match and exits with code 2; run the right one.
- `groot --help` - all options
