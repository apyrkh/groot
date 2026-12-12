## MODIFIED Requirements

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

## ADDED Requirements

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
