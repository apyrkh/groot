## MODIFIED Requirements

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

### Requirement: Output shape
The first line SHALL be `<file> — N symbols` (`1 symbol`, or `<file> — no symbols`), where the file is relative to the root and N counts the listed symbols. Then one line per symbol in source order (by the line of its name), siblings sorted by line: the indent is two spaces per nesting level, then the 1-based line of the symbol's name, two spaces, the label and the name. A constructor named `constructor` is not named twice. Symbols deeper than `depth` SHALL NOT be listed; one last line `+N nested → --depth <depth+1>` SHALL say how many were cut, or `+N nested below --depth 6 → read the file for them` at the largest depth.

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

### Requirement: Line cap
At most 300 symbol lines SHALL be listed. When more are cut, a line `+N more symbols from line L → read from there` SHALL follow, where L is the line of the first cut symbol, with `, or --depth <depth-1> for fewer` added when `depth` is above 1.

#### Scenario: Huge file
- **WHEN** a file has 320 symbols at top level
- **THEN** 300 lines are listed and the last line is `+20 more symbols from line 301 → read from there, or --depth 1 for fewer` for depth 2, or `+20 more symbols from line 301 → read from there` for depth 1
