# Spec Delta

## MODIFIED Requirements

### Requirement: Exports in the outline
The TS provider SHALL give the export data of outline "Export marks" from the export statements of the file, because neither engine says in its document symbols what is exported. Where a statement starts and ends SHALL come from the language server, so the word `export` in a comment, a string, a template string, a regex literal or JSX text SHALL NOT be read, and none of them SHALL hide a later export. A top-level symbol SHALL be exported when its name is in an export statement that declares it: `export`, then the declaration (also with `default`, `declare`, `abstract`, `async` or a decorator in between, and with a decorator before `export`), so every name of a destructuring `const`, `let` or `var` or of a declaration over several lines counts, and another symbol on the same line does not (a name that only starts with a keyword, as `typeDefs`, is not a declaration); when it is named in an `export { … }` list without `from` (also over several lines; `a as b` gives the alias `b`, `a as "b-c"` the alias `"b-c"`), or when it is the name in `export default <name>;` (then it is the default export). A name of a list or of `export default <name>;` that no top-level symbol has (an imported name) SHALL be an entry of its own, labelled `export`, at the statement's line. Any other `export default …` (an anonymous function or class, an expression) SHALL be an entry `export default <first line of its text, without comments>`, in place of the symbol a server names `default` for it. `export = …`, `export import a = …` and `export as namespace X` SHALL be entries with their first line in the same way. An export in the body of a module or a namespace (`declare module "x" {`) is not an export of the file and SHALL NOT be an entry. `export` MAY stand on a line of its own or after another statement on the same line, and comments MAY stand anywhere in a statement. Re-exports SHALL be `export *`, `export * as <name>`, `export { … }` and `export type { … }` with `from`, also over several lines. The symbols that a server lists on an export statement line (tsgo lists the names of an `export { … }` list and of a re-export, typescript-language-server lists `default` for `export default <name>;`) SHALL be left out of the outline. CommonJS exports are not export data; a file that has CommonJS exports and no other export data SHALL say so in the exports view: `<file> — no exports found (CommonJS exports are not read)`, also when several files are outlined.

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

#### Scenario: Regex or JSX text with a quote
- **WHEN** a `.tsx` file has a regex literal with a backtick, a component with the text `don't` and one with a single backtick, and exports after them
- **THEN** `--exports` lists all of these exports, on both engines

#### Scenario: Export on its own line
- **WHEN** `export` is on line 3 and `const two = 2` on line 4
- **THEN** `two` is marked `export`, and `--exports` lists it at line 4

#### Scenario: Two statements on one line
- **WHEN** a line is `const left = 1; export const right = 2; export { left };`, or `namespace Inner { const a = 1; export const b = 2; }`
- **THEN** `left` and `right` are marked `export`, and `Inner` is not

#### Scenario: Decorators
- **WHEN** a file has `@Tag({ a: 1 })` and `export class A {}` on the next line, and `@Tag() export class B {}` on one line
- **THEN** `A` and `B` are marked `export`, on both engines

#### Scenario: Ambient module and `export =`
- **WHEN** a `.d.ts` file has `declare module "*.css" { const classes: object; export default classes; }`, and another one has `export = lib;`
- **THEN** `--exports` says `no exports` for the first and lists `export = lib` for the second

#### Scenario: A file that starts with a block
- **WHEN** a file starts with `{ setup(); }` and ends with `export function run() {}`
- **THEN** `run` is marked `export`, on both engines

#### Scenario: Comment inside a list
- **WHEN** a file has `export { tick as Zed, /* note, more, } */ one as W };`
- **THEN** `tick` is marked with ` as Zed` and `one` with ` as W`

### Requirement: Nameless object literals
For an implementation target, the TS provider SHALL name the target a nameless object literal when the character at its start is `{` and the text before it (on its line, or at the end of the previous non-blank line when nothing is before it) does not end in one of: `const`/`let`/`var` with a name and an optional type, then `=`; a member assignment (`this.store =`, `module.exports =`); a class property (a name at the start of the line, after optional modifiers, with an optional type, then `=`), unless the previous non-blank line ends in `(` or `,` (a parameter of a signature over several lines); `export default`. A `{` after an open `(` (more `(` than `)` in that text) SHALL be nameless: an argument or a default value. Classes and class expressions SHALL never be nameless object literals (a member named like `className` is not a class). Any other target (a method or a property, for `impl` on a method) SHALL be nameless when it is a member of such an object literal: the innermost `{` around it (from the ranges of the language server; without them the target is not nameless) does not follow a name, a `)`, a `>`, a `}` or a string (a class body, a block or the body of `declare module "x"`; `return`, `yield`, `await`, `default`, `case`, `in` and `of` are not names here), and that `{` is nameless by the rule above.

#### Scenario: Rules on both engines
- **WHEN** `impl Store` runs on tsgo and on typescript-language-server with targets `class MemoryStore implements Store`, `return {`, `export const nullStore: Store = {`, `export const other = { … } satisfies Store`, `const StoreClass = class implements Store` and a default parameter `s: Store = { … }`
- **THEN** both engines list the class, `nullStore`, `other` and `StoreClass`, and leave out `return {` and the default parameter

#### Scenario: A default value in a signature over several lines
- **WHEN** a target `{` follows `  options: Opts =` and the previous line is `export function make(`
- **THEN** the provider names it a nameless object literal

#### Scenario: Members of a method
- **WHEN** `impl Store.get` runs on both engines with `get` in a class, in `nullStore: Store = {`, in `other = { … } satisfies Store`, in a class expression, in `return {` and in an object passed as an argument
- **THEN** both engines list the class, `nullStore`, `other` and the class expression, and leave out the members of `return {` and of the argument, counted in the note

#### Scenario: A member assignment
- **WHEN** a target `{` follows `this.store =` in a constructor
- **THEN** the provider does not name it nameless

#### Scenario: Member below JSX text
- **WHEN** a component above has a text with one backtick, and `impl Shape.area` has targets in `return { area() {…} }`, in `const named: Shape = { … }` and in a class
- **THEN** both engines list `named` and the class, and leave out the member of `return {`

#### Scenario: Member of an interface in an ambient module
- **WHEN** `impl` of a property has a target in an interface inside `declare module "x" { … }`
- **THEN** both engines list it

## ADDED Requirements

### Requirement: Brackets inside literals of a declaration
When groot reads a signature, the value of a variable or the head of an interface, brackets and quotes inside strings, template strings, comments and regex literals SHALL NOT count. The members that a server lists from a type literal in the head of an interface SHALL NOT be members of the interface. A `/` that divides SHALL NOT start a regex literal. A comment that ends on the declaration's line before it SHALL NOT be read as part of it.

#### Scenario: Regex as a default value
- **WHEN** `groot def parse --no-body` runs on `export default function parse(re = /[(]/, n = 1) {` with a body of 3 lines
- **THEN** only that line is printed as the signature

#### Scenario: Function value with a regex
- **WHEN** a file has `const after = (sep = /['"]/, b = 2) => { return b; }`
- **THEN** `outline` labels it `function`

#### Scenario: Interface head with a string
- **WHEN** a file has `interface Foo<T = "{">`, on the next line `extends Bar<{ a: T }> {`, and then the property `x`
- **THEN** `outline` lists the property `x` of `Foo` and not `a`, on both engines

#### Scenario: A comment before the declaration on its line
- **WHEN** a line is `*/ export function f(a) {`, or `/** Foo's options */ export interface Foo {`
- **THEN** `def f --no-body` prints that line only, and `outline` lists every member of `Foo`

#### Scenario: Division
- **WHEN** a parameter list has `(a = b / 2, c = d / 4) => {` or `(a = i++ / 2, b = g(c / 4)) => {`
- **THEN** it is read to its closing bracket
