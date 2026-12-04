## Why

Spike S17 measured what agents read code for in real sessions (about 5.2M tokens). Two small shares fit a lookup: "show the function around this line" after a search hit or a stack-trace line (about 4%, today `sed -n a,bp` on a guessed range or a whole-file `cat`), and several definitions in one call (about 0.5%). S17 said "do not build"; the user gave the go on 2026-12-04 for exactly these two ("small gains add up"; block tokens do not matter in sessions of 100-300k tokens). The rescan of real sessions will show which helpers agents use.

## What Changes

- New `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the smallest named symbol around each line, from the server's document symbols (what `outline` uses). A header names the asked place, the symbol (kind, name, `(lines a-b)`) and the symbol around it; then the source in the form of `def`. A line outside every symbol is an error that points to `groot outline <file>`. Several places are answered in order; places inside one symbol print it once.
- `groot def` takes several names: `groot def <name> [<file>[:<line>]] [<name> [<file>[:<line>]] …]`. Each name is answered in order in its single form, an empty line between answers. A list stays in place (no pick); an unknown name is its error line; the others are still answered.
- A call with several targets may print several error lines, each starting `groot: `. Exit 1 when one failed, else 2 when one printed a list, else 0.
- `--help` gets the new forms and the file rule (28 lines at most). The shell instructions block gets two lines; its budget goes from 350 to 410 tokens (the block is 401).
- `outline` gets `data` for the shell (the file's lines and every symbol, locals kept). The MCP text, schemas and goldens do not change.

## Capabilities

### Modified Capabilities

- `shell-command`: commands, output and exit codes, the instructions block.

## Impact

- Code: `src/shell/shell.ts`, `src/shell/format.ts`, new `src/shell/at.ts`, `src/groot.ts`, `src/guide.ts`, `src/tools/outline.ts` (data only).
- Tests: `test/shell/at.test.ts` (pure), `test/shell/read-helpers.test.ts` (real server), new stub-core cases in `test/shell/lookup.test.ts`, two bin cases in `test/shell.test.ts`; fixture file `test/fixtures/shell/src/store.ts`; new goldens `at-store`, `at-format`, `def-several`; updated goldens `help`, `instructions`.
- Docs: README block, `skills/groot/shell-instructions.md`, D9 item 8 in `docs/project-context.md` with the measured numbers.
