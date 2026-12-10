## ADDED Requirements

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

## MODIFIED Requirements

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
