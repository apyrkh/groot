## Why

groot 0.7.0 on real web projects gave answers that looked complete and were not (Part B, step 1, "Evidence"): in an Astro project `refs` said 2 refs in 1 file for a name used in 8 `.astro` files, `rename --dry-run` showed 1 edit and no warning, and `mv --dry-run` updated 2 of 4 importers. `impl <interface>` listed `return {` object literals as implementations, `grep` refused a path under `node_modules` that `def`, `outline` and `refs` accept, and the "no provider" message listed the frozen Python and Java extensions.

## What Changes

- `refs`, `brief`, `rename` and `mv` add one note when the name (or, for `mv`, the old module path) also appears as text in files that can use TS/JS code but that no language server of groot reads (`.astro`, `.vue`, `.svelte`, `.mdx`, `.html`): `(also <N> text mentions in <M> .astro files, not checked)`; `rename` adds `, not renamed`, `mv` adds `, not updated`. The scan reuses the tree scan of the text search (git ignore rules, provider ignored folders, whole-word match) and reads only files with those extensions.
- **BREAKING (output):** `impl <interface>` leaves out object literals that are not bound to a name (`return {`, an argument, a default value), with one note `(<n> object literals without a name left out)`. Classes, class expressions and object literals bound to a `const`/`let`/`var`, a class property or `export default` stay.
- `grep <pattern> <folder>` searches a folder under which the scan keeps no file (under `node_modules`, a gitignored folder) on its own, instead of failing with "no file to search".
- **BREAKING (output):** `no provider for .<ext> (supported: …)` lists only the languages groot serves in full: the frozen Python and Java extensions are left out. Their files are still served.

## Capabilities

### New Capabilities

### Modified Capabilities

- `read-tools`: the note on `lsp_references`; implementations without nameless object literals.
- `symbol-brief`: the note.
- `rename`: the note.
- `file-move`: the note.
- `shell-command`: `grep` on a folder the scan leaves out.
- `lsp-lifecycle`: the supported list of the "no provider" error.
- `ts-provider`: the TS list of files that can use TS code, and the object literal rule.

## Impact

- Code: `src/providers/types.ts` (`textOnlyExtensions`, `nameless implementation` hook, `frozen`), `src/providers/ts/` (the list and the rule), `src/providers/py`, `src/providers/java` (`frozen`), `src/core/{dependents,mentions,tool-core,registry}.ts`, `src/tools/{references,symbol-brief,rename,move-file,definition,ref-search}.ts` and their formatters, `src/shell/grep.ts`.
- Output: goldens of `refs`, `brief`, `rename`, `mv` change only when such files exist; `impl` goldens with object literals change; the "no provider" text changes.
- No new dependency.
