## ADDED Requirements

### Requirement: Outline labels
The TS provider SHALL give `outline` labels from the declaration line, because ts-ls reports a type alias as a variable and tsgo as a class. A keyword directly before the symbol's own name SHALL give the label: `type`, `interface`, `enum`, `class`, `function`, `namespace` (also for `module`), `const`, `let` or `var`; a `const`, `let` or `var` whose value starts with an arrow function or a function expression SHALL be labelled `function` (a value that only holds an arrow, like `xs.map((x) => x)`, keeps the keyword). A child of an enum SHALL be labelled `member` (ts-ls reports a constant). A property or field that is an accessor (`get`/`set`) or whose value starts with a function SHALL be labelled `method` (tsgo reports accessors as properties), so its locals are left out. A top-level symbol on an `import` line, or inside the `{ … }` list of an import split over lines, SHALL be left out (tsgo lists import bindings). In any other case the LSP kind decides.

#### Scenario: Type alias
- **WHEN** the line is `export type Config = { a: number };` and the symbol is `Config`
- **THEN** the label is `type`

#### Scenario: Arrow function constant
- **WHEN** the line is `export const f = async (x: number) => x;`
- **THEN** the label is `function`

#### Scenario: Value that holds an arrow
- **WHEN** the line is `export const doubled = [1, 2].map((x) => x * 2);`
- **THEN** the label is `const`

#### Scenario: Enum member on the enum line
- **WHEN** the line is `enum Color { Red, Green }`, the symbol is `Green` and its parent is the enum
- **THEN** the label is `member`, not `enum`

#### Scenario: Accessor and arrow-valued member
- **WHEN** the property `size` is on the line `get size(): number {`, or `onClick` on `onClick = (e: number) => {`
- **THEN** the label is `method`

#### Scenario: Import binding
- **WHEN** the line is `import { add } from "./math";`, or the symbol is on a line `  add,` of an import list that starts with `import {` on an earlier line
- **THEN** the symbol is left out
