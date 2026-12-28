# outline Specification

## Purpose
The `outline` operation shows the symbols of one file with line numbers, so an agent can learn the shape of a large file without reading it.

## Requirements

### Requirement: Tool and input
The core SHALL offer the operation `outline` with a required `file` (absolute or relative to the workspace root) and an optional integer `depth` (default 2, from 1 to 6). The call SHALL ask the language server for `textDocument/documentSymbol` on the synced file text.

#### Scenario: Default depth
- **WHEN** `groot outline <file>` runs with no `--depth`
- **THEN** the answer is the one of `--depth 2`

#### Scenario: Bad depth
- **WHEN** `depth` is 0
- **THEN** the call fails with a one-line error naming `depth`

### Requirement: Output shape
The first line SHALL be `<file> — N symbols` (`1 symbol`, or `<file> — no symbols`), where the file is relative to the root and N counts the listed symbols. Then one line per symbol in source order (by the line of its name, then by its column), siblings sorted the same way: the indent is two spaces per nesting level, then the 1-based line of the symbol's name, two spaces, the label and the name. An entry whose symbol ends on a line after the line of its name SHALL be printed as `<line>-<end>  <label> <name>`, where `<line>` is the line of the name and `<end>` the last line of the symbol; an entry on one line stays `<line>  <label> <name>`. A constructor named `constructor` is not named twice. Siblings next to each other with the same line and label and no listed children SHALL share one line, their names joined by `, ` (`36  const query, setQuery`); such a shared line SHALL print no range. Symbols deeper than `depth` SHALL NOT be listed; one last line `+N nested → --depth <depth+1>` SHALL say how many were cut, or `+N nested below --depth 6 → read the file for them` at the largest depth.

#### Scenario: Two levels
- **WHEN** a file has an interface, a type alias, a function, and a class with a constructor and a method, and `depth` is 2
- **THEN** the output has the six symbols, the class members indented one level more than the class

#### Scenario: Top level only
- **WHEN** `depth` is 1 and a class has two members
- **THEN** only top-level symbols are listed and the last line is `+2 nested → --depth 2`

#### Scenario: Cut at the largest depth
- **WHEN** `depth` is 6 and a symbol is nested seven levels deep
- **THEN** the last line is `+1 nested below --depth 6 → read the file for them`, with no depth the tool would reject

#### Scenario: No symbols
- **WHEN** the server returns no symbols
- **THEN** the output is `<file> — no symbols`

#### Scenario: Names declared on one line
- **WHEN** a component declares `const [query, setQuery] = useState("")` on line 36
- **THEN** one line `36  const query, setQuery` is listed, the names in source order on both TS engines, and N counts two symbols

#### Scenario: Range of a symbol
- **WHEN** a file has a function `load` with its name on line 10 and its last line 42, and a constant `LIMIT` on line 5 only
- **THEN** the entries are `5  const LIMIT` and `10-42  function load`

#### Scenario: Exports view keeps the range
- **WHEN** `groot outline src/a.ts --exports` lists an exported class on lines 20-90
- **THEN** its entry is `20-90  export class <name>`

### Requirement: Locals are left out
Inside a function, method or constructor, the outline SHALL list only what the provider keeps of the body, at any depth; every other symbol of the body, and everything below a symbol that is left out, SHALL NOT be listed. Without a provider rule, the named inner functions and methods are kept. A kept symbol's own body follows the same rule. The TS provider SHALL keep named inner functions (declarations and function-valued constants), a variable whose value is a call of a hook (a name `use` followed by an upper-case letter or a digit, also as `X.useY`), a callback of a hook call made as a statement directly in a function body, and test entries (see ts-provider "Test calls in the outline"); it SHALL NOT keep other anonymous callbacks (`<function>`, `items.map() callback`) or other locals.

A symbol that is not a function, method or constructor and has exactly one listed child, a `function` on the symbol's own line whose name the server made up or is the symbol's own name (`const X = wrap((p) => {…})`, `const X = wrap(function X…)`), SHALL list that function's listed children as its own instead of the function.

#### Scenario: A wrapped component
- **WHEN** a TSX file declares `export const Filter = memo((props) => { const pick = …; … })` and `export const Field = forwardRef(function Field(props, ref) { const [open, setOpen] = useState(false); function toggle() {…} … })`
- **THEN** with the default depth `pick` is listed one level under `export const Filter`, and `const open, setOpen` and `function toggle` one level under `export const Field`, with no line for the wrapped function, on both TS engines

#### Scenario: Function with locals
- **WHEN** a function declares a local function and a local constant
- **THEN** the function and its local function are listed, the constant is not

#### Scenario: Component file
- **WHEN** a TSX component declares state with `useState`, a ref with `useRef`, values with `useMemo` and `useCallback`, an effect with `useEffect(() => …)`, two handlers (a `const` arrow and a `function`), a plain constant, and inline JSX arrows, and the outline runs with the default depth
- **THEN** the component's state, hook values, effect and handlers are listed one level under the component with their lines; the plain constant, the locals of the handlers and the JSX arrows are not; both TS engines give the same output

#### Scenario: Tests inside a describe callback
- **WHEN** a `describe` callback holds `it` callbacks and a `items.map() callback`
- **THEN** the `it` entries are listed under the `describe` entry and the map callback is not

### Requirement: Labels
The label SHALL come from the provider's `outlineLabel` when it returns one, else from the LSP symbol kind name (`class`, `method`, `property`, `function`, `const`, `var`, `enum`, `interface`, `constructor`, `namespace` and so on). A symbol for which the provider returns `null` SHALL be left out. A member of an enum SHALL be labelled `member` (from the LSP kind, or from the provider when its server reports another kind).

#### Scenario: Same labels on both TS engines
- **WHEN** the same TS file is outlined with ts-ls and with tsgo
- **THEN** the labels and lines of all listed symbols are the same

### Requirement: Line cap
At most 300 symbol lines SHALL be listed. When more are cut, a line `+N more symbols from line L → read from there` SHALL follow, where L is the line of the first cut symbol, with `, or --depth <depth-1> for fewer` added when `depth` is above 1.

#### Scenario: Huge file
- **WHEN** a file has 320 symbols at top level
- **THEN** 300 lines are listed and the last line is `+20 more symbols from line 301 → read from there, or --depth 1 for fewer` for depth 2, or `+20 more symbols from line 301 → read from there` for depth 1

### Requirement: Server answers
A flat answer (`SymbolInformation[]`) SHALL be listed with every symbol at the top level, named `container.name` when it has a container. When the server has no `documentSymbol` capability, the call SHALL fail with a one-line error. A file that is not found, or that no provider claims, SHALL fail with a one-line error like the other file tools. The client SHALL announce support for hierarchical document symbols.

#### Scenario: Flat answer
- **WHEN** the server answers with a flat list
- **THEN** all symbols are listed at the top level in line order

#### Scenario: No capability
- **WHEN** the server has no `documentSymbol` capability
- **THEN** the result is an error: `this language server has no outline support; read the file`

#### Scenario: Missing file
- **WHEN** the file does not exist
- **THEN** the result is a one-line error naming the file

### Requirement: Same output on both TS engines for TSX
`outline` of a TSX component file SHALL give the same text with tsgo and with typescript-language-server.

#### Scenario: TSX fixture
- **WHEN** the TSX fixture is outlined with each engine
- **THEN** the two outputs are equal

### Requirement: Export marks
A provider MAY say which top-level symbols of a file are exported, with an optional alias, and which statements re-export from other files. A listed top-level symbol that is exported SHALL be printed with `export ` before its label (`export default ` for the default export), and with ` as <alias>` after its name when it is exported under another name. A re-export statement SHALL be an entry of its own at its first line, labelled `export`, its name the statement after `export` joined to one line and cut at 120 characters with `…` (`12  export * from "./button"`). A re-export entry is not followed into the other file. Re-export entries count as symbols in the header.

#### Scenario: Marks
- **WHEN** a TS file declares `export const a`, `const b`, `function c`, `export default function d`, `class E`, and has `export { b, c as cc };` and `export default E;`
- **THEN** the entries are `export const a`, `export const b`, `export function c as cc`, `export default function d`, `export default class E`, and there is no entry for the two export statements, on both TS engines

#### Scenario: Index file
- **WHEN** a file holds `export * from "./button";` on line 1 and `export { Card, type CardProps } from "./card";` on line 2
- **THEN** the entries are `1  export * from "./button"` and `2  export { Card, type CardProps } from "./card"`, and the header says 2 symbols

### Requirement: Exports view
With `--exports`, each file SHALL list only its exported top-level symbols and its re-export entries, with no nested symbols and no nested-count line, and the header SHALL be `<file> — N exports` (`1 export`), or `<file> — no exports`. When several files are outlined, a file with no exports SHALL print no section, and one last line `(<N> files with no exports)` SHALL count them.

#### Scenario: Files of a package
- **WHEN** `groot outline packages/ui/src/*.ts --exports` runs on 4 files, one of them with no exports
- **THEN** 3 sections with only exported entries are printed, then `(1 file with no exports)`

#### Scenario: One file without exports
- **WHEN** `groot outline src/main.ts --exports` runs and the file exports nothing
- **THEN** the output is `src/main.ts — no exports`

### Requirement: Test entries
A provider MAY mark symbols as test entries (a test, a group of tests or a test hook), with a shown name. A test entry SHALL be printed with its name alone (no label word) and with its range in place of its line: `<start>-<end>  <name>`. When `--depth` is not given, or is 2 (the default) or more, a test entry SHALL be listed at any depth when its parent is listed; its other children follow the depth. So the `--depth N` hint never hides a test entry. A `--depth 1` (also the default with several files) SHALL hold for every entry.

#### Scenario: Nested groups
- **WHEN** a test file has `describe("cart")` on lines 3-46 holding `it("adds an item")` on lines 7-9 and `describe("nested")` on lines 16-20 holding `it("works")` on lines 17-19, and `groot outline` runs without `--depth`
- **THEN** the entries are `3-46  describe("cart")`, `  7-9  it("adds an item")`, `  16-20  describe("nested")` and `    17-19  it("works")` (each with the outline indent), on both TS engines

#### Scenario: Depth given
- **WHEN** the same file is outlined with `--depth 1`
- **THEN** only `3-46  describe("cart")` is listed of the tests, and the nested-count line counts the rest

#### Scenario: More depth asked for
- **WHEN** the same file is outlined with `--depth 2` or `--depth 3`
- **THEN** every test entry is listed, as without `--depth`

### Requirement: Property groups
When a listed symbol labelled `const`, `let` or `var` has more than 10 direct children labelled `property`, the outline SHALL show one entry for them in the place of the first, `<a>-<b>  <n> properties`, where `<a>` is the line of the first and `<b>` the last line of the last, with the properties under it (a larger `--depth` lists them). Its other children SHALL stay as they are. Members of an interface, class, type or enum SHALL NOT be grouped. `at` and `grep` SHALL answer as they do without the group: they read every symbol (for a key of an object literal they name the variable, as before).

#### Scenario: A style sheet
- **WHEN** `const styles = StyleSheet.create({ … })` on lines 732-796 holds 24 keys on lines 733-795 and the outline runs with the default depth
- **THEN** the entries are `732-796  const styles` and, under it, `733-795  24 properties`, and `--depth 3` lists the 24 under that line

#### Scenario: Ten properties
- **WHEN** a constant object holds 10 properties
- **THEN** each property has its own entry

#### Scenario: An interface
- **WHEN** an interface declares 20 properties
- **THEN** each property has its own entry

### Requirement: Exports without ranges
When the language server gives no ranges for a possible export statement, the outline SHALL end with the note `(exports may be missing, see lines <a>, <b>: the language server gave no ranges for them)`, at most 10 lines and `…`. The exports view SHALL NOT say `no exports` for such a file: without any other export its header is `<file> — exports not read`, and with several files it keeps its section.

#### Scenario: Server without ranges
- **WHEN** a file has `export const a = 1` on line 1 and the server fails on the range request
- **THEN** `groot outline <file> --exports` prints `<file> — exports not read` and the note with line 1

#### Scenario: No export in the text
- **WHEN** a file has no word `export`
- **THEN** no range request is sent, and the answer is `<file> — no exports`

### Requirement: Tests in a callback
A test entry inside a symbol that the outline leaves out (a callback such as `rows.forEach(…)`, a local) SHALL be listed in the place of that symbol. A made-up name of a callback around tests SHALL NOT be an entry.

#### Scenario: Tests in a loop
- **WHEN** `describe("sizes")` holds `[1, 2].forEach((n) => { test(`size ${n}`, () => {…}); })`, and the same loop stands at the top level
- **THEN** each `test(…)` is an entry, the first under `describe("sizes")`, and there is no entry for `forEach`
