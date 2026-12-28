# Spec Delta

## MODIFIED Requirements

### Requirement: Text mentions in files no server reads
When the provider of the server names extensions of files that can use its code but that no server of groot reads (see ts-provider "Files that use TS code and no server reads"), `lsp_references` SHALL scan those files of the root for the symbol name as a whole word (the same rule as the dependents step), with the file set of the text search (in a git work tree what git keeps; without the provider's ignored folders; up to the 8 MB file size limit of `groot grep`). When at least one line matches, the answer SHALL end with one note `(also <N> text mentions in <M> <exts> files, not checked)` before the warming note, where `N` counts lines, `M` counts files, `<exts>` are the extensions of those files in alphabetical order joined by `/`, and `mention`/`file` are singular for 1. When the walk limit cut the scan, the note SHALL say `at least <N>`. The note SHALL NOT list the files or claim that the mentions are references. Without matches, or without such extensions, nothing SHALL be printed and no extra scan SHALL run. Nor for a local: when the definition of the name is one place and the server's document symbols list it there (one symbol of that name on that line) directly in the body of a function, method or constructor and not as a member (property, field, method, constructor), no other file can use it, so there SHALL be no note (the symbols are asked only when the scan found a mention). A parameter (servers do not list one), a member of a local value and anything unsure keep the note.

#### Scenario: A component used in Astro pages
- **WHEN** `formatDate` is declared in `src/lib/date.ts`, used in `src/lib/feed.ts`, and named in 3 lines of 2 `.astro` files
- **THEN** `groot refs formatDate` lists the reference in `src/lib/feed.ts` and ends with `(also 3 text mentions in 2 .astro files, not checked)`

#### Scenario: A local
- **WHEN** `const today` is declared in the body of `clock()` and `.astro` files name `today`
- **THEN** `groot refs today` lists its references with no note; `rename` adds none either

#### Scenario: No such files
- **WHEN** the root has no `.astro`, `.vue`, `.svelte`, `.mdx` or `.html` file that holds the name
- **THEN** the output is unchanged

#### Scenario: Ignored folder
- **WHEN** the only `.html` file with the name is under a gitignored folder or under `dist`
- **THEN** no note is printed
