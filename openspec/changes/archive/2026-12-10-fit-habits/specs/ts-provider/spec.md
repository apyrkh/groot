## ADDED Requirements

### Requirement: Exports in the outline
The TS provider SHALL give the export data of outline "Export marks" from the source text, because neither engine says in its document symbols what is exported. A top-level symbol SHALL be exported when its declaration line has `export` before the declaration keyword and the name (also with `default`, `declare`, `abstract` or `async` in between; a name that only starts with a keyword, as `typeDefs`, is not a declaration), or before a destructuring `const`, `let` or `var`, when it is named in an `export { … }` list without `from` (also over several lines; `a as b` gives the alias `b`), or when it is the name in `export default <name>;` (then it is the default export). A name of a list or of `export default <name>;` that no top-level symbol has (an imported name) SHALL be an entry of its own, labelled `export`, at the statement's line. Any other `export default …` (an anonymous function or class, an expression) SHALL be an entry `export default <text as written on its line>`, in place of the symbol a server names `default` for it. Lines that start inside a block comment or a template string SHALL NOT be read for exports. Re-exports SHALL be `export *`, `export * as <name>`, `export { … }` and `export type { … }` with `from`, also over several lines. The symbols that a server lists on an export statement line (tsgo lists the names of an `export { … }` list and of a re-export, typescript-language-server lists `default` for `export default <name>;`) SHALL be left out of the outline. CommonJS exports are not export data; a file that has CommonJS exports and no other export data SHALL say so in the exports view: `<file> — no exports found (CommonJS exports are not read)`, also when several files are outlined.

#### Scenario: Same marks on both engines
- **WHEN** a fixture file with every form above is outlined with tsgo and with typescript-language-server
- **THEN** the two outputs are equal, and each exported symbol is marked once

#### Scenario: Export list over several lines
- **WHEN** a file ends with `export {` / `  parse,` / `  format as fmt,` / `};`
- **THEN** `parse` is marked `export` and `format` is marked `export` with ` as fmt`

#### Scenario: CommonJS
- **WHEN** a `.cjs` file sets `module.exports = { run }`
- **THEN** `run` is not marked, and `--exports` prints `src/x.cjs — no exports found (CommonJS exports are not read)`

#### Scenario: Forms that are easy to read wrong
- **WHEN** a file has `export * from` and `export { x }` lines inside a template string, `export const { left, right } = …`, `export { a, a as again }` for an imported `a`, and `export default function () {…}`
- **THEN** `--exports` lists `export const left, right`, `export a, a as again` and `export default function () {`, and nothing from the template string, on both engines

#### Scenario: A name that starts with a keyword
- **WHEN** a file has `const typeDefs = …` and `export default typeDefs;`
- **THEN** the entry is `export default const typeDefs`

### Requirement: Test calls in the outline
The TS provider SHALL make a test entry of each callback whose server name is `<callee>(<title>) callback` or `<callee>() callback`, where the callee is `describe`, `it`, `test`, `suite`, `context` or `bench`, each optionally followed by one or more of `.only`, `.skip`, `.todo`, `.concurrent`, `.sequential`, `.fails`, `.fixme`, `.serial`, `.describe`, `.step`, or is one of the hooks `beforeAll`, `beforeEach`, `afterAll`, `afterEach`. This holds in any file, at the top level and inside function bodies. The shown name SHALL be `<callee>(<title>)` with the title as the server wrote it, cut at 100 characters with `…` (so a cut of the server never shows), and `<callee>()` for a hook. When the server gives no title (`it() callback`), the title SHALL be the first argument as written on the call's line when the call, that argument and the callback's start are on one line, else `…`. A callback of `.each` (no name, or `<function>`) is not a test entry.

#### Scenario: Forms of test calls
- **WHEN** a test file holds `describe`, `it`, `it.skip`, `test.only`, `test.describe`, `beforeEach` and a nested `describe` with a `function () {}` callback
- **THEN** each is a test entry with its range, the names are `describe("cart")`, `it("adds an item")`, `it.skip("skipped one")`, `test.only("only one")`, `test.describe("playwright style")`, `beforeEach()`, `describe("nested")`, and tsgo and typescript-language-server give the same outline

#### Scenario: Long title
- **WHEN** a test title has 160 characters
- **THEN** the name shows its first 100 characters and `…`, the same on both engines

#### Scenario: Computed title
- **WHEN** a line is `it(name + " computed", () => {`
- **THEN** the name is `it(name + " computed")`

#### Scenario: Each table
- **WHEN** a file holds `test.each([[1, 2]])("adds %i", (a, b) => {…})`
- **THEN** there is no test entry for it on either engine
