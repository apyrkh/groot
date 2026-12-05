# outline Specification

## Purpose
The `outline` tool shows the symbols of one file with line numbers, so an agent can learn the shape of a large file without reading it.

## Requirements

### Requirement: Tool and input
groot SHALL offer a tool named `outline` with a required `file` (absolute or relative to the workspace root) and an optional integer `depth` (default 2, from 1 to 6). The call SHALL ask the language server for `textDocument/documentSymbol` on the synced file text.

#### Scenario: Schema
- **WHEN** a client lists tools
- **THEN** `outline` has required property `file` and optional `depth` with default 2

#### Scenario: Bad depth
- **WHEN** `depth` is 0
- **THEN** the call fails with a one-line error naming `depth`

### Requirement: Output shape
The first line SHALL be `<file> — N symbols` (`1 symbol`, or `<file> — no symbols`), where the file is relative to the root and N counts the listed symbols. Then one line per symbol in source order (by the line of its name, then by its column), siblings sorted the same way: the indent is two spaces per nesting level, then the 1-based line of the symbol's name, two spaces, the label and the name. A constructor named `constructor` is not named twice. Siblings next to each other with the same line and label and no listed children SHALL share one line, their names joined by `, ` (`36  const query, setQuery`). Symbols deeper than `depth` SHALL NOT be listed; one last line `+N nested → --depth <depth+1>` SHALL say how many were cut, or `+N nested below --depth 6 → read the file for them` at the largest depth.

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

### Requirement: Locals are left out
Inside a function, method or constructor, the outline SHALL list only what the provider keeps of the body, at any depth; every other symbol of the body, and everything below a symbol that is left out, SHALL NOT be listed. Without a provider rule, the named inner functions and methods are kept. A kept symbol's own body follows the same rule. The TS provider SHALL keep named inner functions (declarations and function-valued constants), a variable whose value is a call of a hook (a name `use` followed by an upper-case letter or a digit, also as `X.useY`), and a callback of a hook call made as a statement directly in a function body; it SHALL NOT keep anonymous callbacks (`<function>`, `items.map() callback`) or other locals.

A symbol that is not a function, method or constructor and has exactly one listed child, a `function` on the symbol's own line whose name the server made up or is the symbol's own name (`const X = wrap((p) => {…})`, `const X = wrap(function X…)`), SHALL list that function's listed children as its own instead of the function.

#### Scenario: A wrapped component
- **WHEN** a TSX file declares `export const Filter = memo((props) => { const pick = …; … })` and `export const Field = forwardRef(function Field(props, ref) { const [open, setOpen] = useState(false); function toggle() {…} … })`
- **THEN** with the default depth `pick` is listed one level under `const Filter`, and `const open, setOpen` and `function toggle` one level under `const Field`, with no line for the wrapped function, on both TS engines

#### Scenario: Function with locals
- **WHEN** a function declares a local function and a local constant
- **THEN** the function and its local function are listed, the constant is not

#### Scenario: Component file
- **WHEN** a TSX component declares state with `useState`, a ref with `useRef`, values with `useMemo` and `useCallback`, an effect with `useEffect(() => …)`, two handlers (a `const` arrow and a `function`), a plain constant, and inline JSX arrows, and the outline runs with the default depth
- **THEN** the component's state, hook values, effect and handlers are listed one level under the component with their lines; the plain constant, the locals of the handlers and the JSX arrows are not; both TS engines give the same output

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
