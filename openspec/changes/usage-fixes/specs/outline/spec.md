## MODIFIED Requirements

### Requirement: Output shape
NOTE FOR THE BUILDER (task 1.1): copy the full requirement from `openspec/specs/outline/spec.md` and change it so that: an entry whose symbol ends on a line after the line of its name is printed as `<line>-<end>  <label> <name>`, where `<line>` is the line of the name and `<end>` the last line of the symbol; an entry on one line stays `<line>  <label> <name>`; siblings that share one output line print no range. Keep every other sentence and scenario.

#### Scenario: Range of a symbol
- **WHEN** a file has a function `load` with its name on line 10 and its last line 42, and a constant `LIMIT` on line 5 only
- **THEN** the entries are `5  const LIMIT` and `10-42  function load`

#### Scenario: Exports view keeps the range
- **WHEN** `groot outline src/a.ts --exports` lists an exported class on lines 20-90
- **THEN** its entry is `20-90  export class <name>`

## ADDED Requirements

### Requirement: Property groups
When a listed symbol labelled `const`, `let` or `var` has more than 10 direct children labelled `property`, the outline SHALL show one entry for them in the place of the first, `<a>-<b>  <n> properties`, where `<a>` is the line of the first and `<b>` the last line of the last, with the properties under it (a larger `--depth` lists them). Its other children SHALL stay as they are. Members of an interface, class, type or enum SHALL NOT be grouped. `at` and `grep` SHALL still name the property.

#### Scenario: A style sheet
- **WHEN** `const styles = StyleSheet.create({ … })` on lines 732-796 holds 24 keys on lines 733-795 and the outline runs with the default depth
- **THEN** the entries are `732-796  const styles` and, under it, `733-795  24 properties`, and `--depth 3` lists the 24 under that line

#### Scenario: Ten properties
- **WHEN** a constant object holds 10 properties
- **THEN** each property has its own entry

#### Scenario: An interface
- **WHEN** an interface declares 20 properties
- **THEN** each property has its own entry
