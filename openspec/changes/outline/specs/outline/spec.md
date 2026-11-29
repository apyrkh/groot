## Purpose

The `outline` tool shows the symbols of one file with line numbers, so an agent can learn the shape of a large file without reading it.

## ADDED Requirements

### Requirement: Tool and input
groot SHALL offer a tool named `outline` with a required `file` (absolute or relative to the workspace root) and an optional integer `depth` (default 2, from 1 to 6). The call SHALL ask the language server for `textDocument/documentSymbol` on the synced file text.

#### Scenario: Schema
- **WHEN** a client lists tools
- **THEN** `outline` has required property `file` and optional `depth` with default 2

#### Scenario: Bad depth
- **WHEN** `depth` is 0
- **THEN** the call fails with a one-line error naming `depth`

### Requirement: Output shape
The first line SHALL be `<file> — N symbols` (`1 symbol`, or `<file> — no symbols`), where the file is relative to the root and N counts the listed symbols. Then one line per symbol in source order (by the line of its name), siblings sorted by line: the indent is two spaces per nesting level, then the 1-based line of the symbol's name, two spaces, the label and the name. When the name equals the label (a constructor) it is not repeated. Symbols deeper than `depth` SHALL NOT be listed; one last line `+N nested → depth=<depth+1>` SHALL say how many were cut.

#### Scenario: Two levels
- **WHEN** a file has an interface, a type alias, a function, and a class with a constructor and a method, and `depth` is 2
- **THEN** the output has the six symbols, the class members indented one level more than the class

#### Scenario: Top level only
- **WHEN** `depth` is 1 and a class has two members
- **THEN** only top-level symbols are listed and the last line is `+2 nested → depth=2`

#### Scenario: No symbols
- **WHEN** the server returns no symbols
- **THEN** the output is `<file> — no symbols`

### Requirement: Locals are left out
Symbols inside a function, method or constructor SHALL NOT be listed, at any depth.

#### Scenario: Function with locals
- **WHEN** a function declares a local function and a local constant
- **THEN** only the function is listed

### Requirement: Labels
The label SHALL come from the provider's `outlineLabel` when it returns one, else from the LSP symbol kind name (`class`, `method`, `property`, `function`, `const`, `var`, `enum`, `interface`, `constructor`, `namespace` and so on). A symbol for which the provider returns `null` SHALL be left out. A member of an enum SHALL be labelled `member`.

#### Scenario: Same labels on both TS engines
- **WHEN** the same TS file is outlined with ts-ls and with tsgo
- **THEN** the labels and lines of the top-level symbols are the same

### Requirement: Line cap
At most 300 symbol lines SHALL be listed. When more are cut, a line `+N more symbols` SHALL follow, with the hint `→ depth=<depth-1> for fewer` when `depth` is above 1.

#### Scenario: Huge file
- **WHEN** a file has 320 symbols at top level
- **THEN** 300 lines are listed and the last line is `+20 more symbols → depth=1 for fewer` for depth 2, or `+20 more symbols` for depth 1

### Requirement: Server answers
A flat answer (`SymbolInformation[]`) SHALL be listed with every symbol at the top level, named `container.name` when it has a container. When the server has no `documentSymbol` capability, the call SHALL fail with a one-line error. A file that is not found, or that no provider claims, SHALL fail with a one-line error like the other file tools. The client SHALL announce support for hierarchical document symbols.

#### Scenario: Flat answer
- **WHEN** the server answers with a flat list
- **THEN** all symbols are listed at the top level in line order

#### Scenario: No capability
- **WHEN** the server has no `documentSymbol` capability
- **THEN** the result is an error: `this language server has no outline support; use Read`

#### Scenario: Missing file
- **WHEN** the file does not exist
- **THEN** the result is a one-line error naming the file
