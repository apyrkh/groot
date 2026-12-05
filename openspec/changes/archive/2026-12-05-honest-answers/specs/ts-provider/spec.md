## ADDED Requirements

### Requirement: Files that use TS code and no server reads
The TS provider SHALL name `.astro`, `.vue`, `.svelte`, `.mdx` and `.html` as the files that can use TS/JS code (an import, a component tag, a script) but that no server of groot reads, for the notes of read-tools "Text mentions in files no server reads". A file that a provider claims SHALL never count as such a file.

#### Scenario: A Svelte file
- **WHEN** `src/App.svelte` imports `formatDate`
- **THEN** it counts toward the note of `groot refs formatDate`

### Requirement: Nameless object literals
For an implementation target, the TS provider SHALL name the target a nameless object literal when the character at its start is `{` and the text before it (on its line, or at the end of the previous non-blank line when nothing is before it) does not end in one of: `const`/`let`/`var` with a name and an optional type, then `=`; a member assignment (`this.store =`, `module.exports =`); a class property (a name at the start of the line, after optional modifiers, with an optional type, then `=`), unless the previous non-blank line ends in `(` or `,` (a parameter of a signature over several lines); `export default`. A `{` after an open `(` (more `(` than `)` in that text) SHALL be nameless: an argument or a default value. Classes and class expressions SHALL never be nameless object literals.

#### Scenario: Rules on both engines
- **WHEN** `impl Store` runs on tsgo and on typescript-language-server with targets `class MemoryStore implements Store`, `return {`, `export const nullStore: Store = {`, `export const other = { … } satisfies Store`, `const StoreClass = class implements Store` and a default parameter `s: Store = { … }`
- **THEN** both engines list the class, `nullStore`, `other` and `StoreClass`, and leave out `return {` and the default parameter

#### Scenario: A default value in a signature over several lines
- **WHEN** a target `{` follows `  options: Opts =` and the previous line is `export function make(`
- **THEN** the provider names it a nameless object literal

#### Scenario: A member assignment
- **WHEN** a target `{` follows `this.store =` in a constructor
- **THEN** the provider does not name it nameless
