## Why

The web layer of a JS/TS project is TS and TSX plus the CSS, HTML and JSON files around them (Part B, step 4). Today `outline`, `at` and `check` answer `no provider` for those files, and `grep` shows their hits without context, so `grep <class>` shows the `className` side of a link with its component and the CSS side as bare lines. No language server is needed for their structure: a parser gives it (Part B: the standard CSS/HTML/JSON servers add little beyond structure, at 93 MB).

## What Changes

- New kind of language: **structure only**. groot parses the file itself (tree-sitter, bundled grammars) and starts no language server.
- CSS (`.css`), HTML (`.html`, `.htm`) and JSON (`.json`, `.jsonc`, also JSON with comments such as `tsconfig.json`) get:
  - `outline`: CSS rules, at-rules (`@media`, `@layer`, `@theme`, `@utility`, `@import`…) as parents, and custom properties (`--x`), no other declarations; HTML landmark elements and elements with an `id`, as `tag#id.class…`; JSON keys by depth, objects inside arrays as `[i]`.
  - `at <file>:<line>`: the enclosing rule, element or JSON key path (`compilerOptions.paths["@/*"]`), with its source.
  - `grep`: each hit of such a file under its enclosing rule, element or key path.
- Every other command on such a file (`def`, `refs`, `hover`, `brief`, `rename`, `impl`, `check`, `mv`) answers with one line: `not available for .css files: groot reads only their structure (outline, at, grep)`.
- A file over 2 MB, or with a line over 50000 characters (minified, the rule of `grep` and `at`), gets no structure: `outline` and `at` say so in one line, `grep` shows its hits without symbols.
- `groot status` lists CSS, HTML and JSON as `(structure only: outline, at, grep)` with the bundled grammar.
- **BREAKING (output):** `grep`'s separator becomes `-- other files --` (non-TS files can have structure now), and the note for files without symbols no longer blames the language server.
- The instructions block says that `outline`, `at` and `grep` also read CSS, HTML and JSON files.
- New dependency `web-tree-sitter` (WASM, no install script, no compile step); three grammar `.wasm` files ship in the package. The parser loads only when such a file is asked for.

## Capabilities

### New Capabilities

- `file-structure`: structure of CSS, HTML and JSON files without a language server: outline, enclosing place, refusals, guards, status line.

### Modified Capabilities

- `shell-command`: `grep` groups hits of structure files; the separator and the failed-symbols note change.
- `server-status`: the found block also lists the structure-only languages.
- `agent-guide`: the block names the structure-only files.

## Impact

- Code: `src/providers/types.ts` (the `StructureProvider` seam), new `src/providers/web/` (tree-sitter loader, one walker per language), `src/core/{tool-core,registry,status}.ts`, `src/tools/outline.ts`, outline/at/grep formatters, `src/shell/{at,grep,deps}.ts`, `src/boot.ts`, `src/guide.ts`.
- Package: dependency `web-tree-sitter`; new folder `grammars/` in `files`.
- Output: goldens for the new files; the grep separator and one note change in existing goldens.
- Nothing changes for TS/JS calls: no parser load, same server use.
