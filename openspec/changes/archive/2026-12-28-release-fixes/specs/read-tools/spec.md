## MODIFIED Requirements

### Requirement: Text mentions in files no server reads
When the provider of the server names extensions of files that can use its code but that no server of groot reads (see ts-provider "Files that use TS code and no server reads"), `refs` SHALL scan those files of the root for the symbol name as a whole word (the same rule as the dependents step), with the file set of the text search (in a git work tree what git keeps; without the provider's ignored folders; up to the 8 MB file size limit of `groot grep`). When at least one line matches, the answer SHALL end with one note `(also <N> text mentions in <M> <exts> files, not checked)` (for one or two files, their paths instead of `<M> <exts> files`: `in src/App.vue`) before the warming note, where `N` counts lines, `M` counts files, `<exts>` are the extensions of those files in alphabetical order joined by `/`, and `mention`/`file` are singular for 1. When the walk limit cut the scan, the note SHALL say `at least <N>`. The note SHALL NOT list more than two files or claim that the mentions are references. Without matches, or without such extensions, nothing SHALL be printed and no extra scan SHALL run. Nor for a local: when the definition of the name is one place and the server's document symbols list it there (one symbol of that name on that line) directly in the body of a function, method or constructor and not as a member (property, field, method, constructor), no other file can use it, so there SHALL be no note (the symbols are asked only when the scan found a mention). A parameter (servers do not list one), a member of a local value and anything unsure keep the note.

#### Scenario: A component used in Astro pages
- **WHEN** `formatDate` is declared in `src/lib/date.ts`, used in `src/lib/feed.ts`, and named in 3 lines of 2 `.astro` files
- **THEN** `groot refs formatDate` lists the reference in `src/lib/feed.ts` and ends with `(also 3 text mentions in src/pages/a.astro, src/pages/b.astro, not checked)`

#### Scenario: A local
- **WHEN** `const today` is declared in the body of `clock()` and `.astro` files name `today`
- **THEN** `groot refs today` lists its references with no note; `rename` adds none either

#### Scenario: No such files
- **WHEN** the root has no `.astro`, `.vue`, `.svelte`, `.mdx` or `.html` file that holds the name
- **THEN** the output is unchanged

#### Scenario: Ignored folder
- **WHEN** the only `.html` file with the name is under a gitignored folder or under `dist`
- **THEN** no note is printed

### Requirement: Implementations without nameless object literals
`def` with `kind: implementation` SHALL leave out a target that the provider names a nameless object literal (see ts-provider "Nameless object literals"), before paging and counting, and SHALL add one note `(<n> object literals without a name left out)` (`1 object literal`) when it left any out. It SHALL also leave out, with no note, a target that the provider says is no implementation because its type only holds the name (see ts-provider "Values that only hold a type"). A target in a file it cannot read, or outside a `file:` URI, SHALL stay. When every target was left out, the answer SHALL be `no implementations found for <symbol> at <line>:<col>` with the note.

#### Scenario: A factory and a class
- **WHEN** `Store` is implemented by `class MemoryStore implements Store` and by `return { get, set }` in `makeStore(): Store`
- **THEN** `groot impl Store` prints `Store: 1 implementation`, the class, and `(1 object literal without a name left out)`

#### Scenario: A typed constant
- **WHEN** `export const nullStore: Store = { … }` implements `Store`
- **THEN** it stays in the list

#### Scenario: A method
- **WHEN** `groot impl Store.get` finds `get` in the class and in the `return { get() {…} }` of `makeStore`
- **THEN** it prints the class's `get` and `(1 object literal without a name left out)`

#### Scenario: Lists of the type
- **WHEN** a file has `const all: Store[] = []` and `function run(stores: Store[] = []) {}`
- **THEN** `groot impl Store` lists neither, and counts neither
