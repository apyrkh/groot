## ADDED Requirements

### Requirement: Declaration on the line of an import
Only the names inside an import statement SHALL be import bindings. A declaration on the same line after the end of the import SHALL be a symbol like any other, for `outline`, the name lookup and the commands that use them.

#### Scenario: Import and export on one line
- **WHEN** a file has the line `import { a } from "./a"; export const b = 1;`
- **THEN** `groot def b` prints the declaration, `outline` lists `b` as exported, and `a` is not listed
