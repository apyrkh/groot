## ADDED Requirements

### Requirement: Outline labels
The TS provider SHALL give `outline` labels from the declaration line, because ts-ls reports a type alias as a variable and tsgo as a class. A keyword directly before the symbol's own name SHALL give the label: `type`, `interface`, `enum`, `class`, `function`, `namespace` (also for `module`), `const`, `let` or `var`; a `const`, `let` or `var` whose value is an arrow function or a function expression SHALL be labelled `function`. A symbol on an `import` line SHALL be left out (tsgo lists import bindings). In any other case the LSP kind decides.

#### Scenario: Type alias
- **WHEN** the line is `export type Config = { a: number };` and the symbol is `Config`
- **THEN** the label is `type`

#### Scenario: Arrow function constant
- **WHEN** the line is `export const f = async (x: number) => x;`
- **THEN** the label is `function`

#### Scenario: Enum member on the enum line
- **WHEN** the line is `enum Color { Red, Green }` and the symbol is `Green`
- **THEN** no label is given, and the LSP kind decides

#### Scenario: Import binding
- **WHEN** the line is `import { add } from "./math";`
- **THEN** the symbol is left out
