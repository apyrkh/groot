# symbol-brief Specification

## Purpose
The `symbol_brief` tool answers "what is this symbol" in one call: definition, signature, first doc line, reference count and callers.

## Requirements

### Requirement: Tool and input
groot SHALL offer a tool named `symbol_brief` with the common position input of the read tools (`file`, `line` required; `symbol`, `column`, `occurrence` optional).

#### Scenario: Schema
- **WHEN** a client lists tools
- **THEN** `symbol_brief` has required properties `file` and `line`, and no other required property

### Requirement: Output shape
The first line SHALL be `<symbol> — <kind>, <path>:<line>:<col>` for the declaration (the first definition target; paths relative to the workspace root, absolute when outside it); `<kind>, ` is left out when the kind is unknown, and ` (+N more definitions)` is added when the server returns more than one target. Then, each on its own line indented two spaces, the signature (the hover's first block on one line, at most 200 characters) and the first documentation line (at most 120 characters, no `@tag` lines); either is left out when there is none. The last line SHALL be `N refs in M files · callers: <path>:<line> <name>, … (+K)`: at most 5 callers sorted by path and position, `<line>` the first call site in that caller, `(+K)` the callers not shown. With no references it SHALL be `0 refs`. No definition SHALL print `no definition found for <symbol> at <line>:<col>`.

#### Scenario: Function with callers
- **WHEN** the symbol is a function with doc comment, used in several files
- **THEN** the output has the header, the signature, the doc line, and the refs and callers line

#### Scenario: Declaration is not a reference
- **WHEN** the tool is asked from a use site, an import line or the declaration
- **THEN** the declaration is not counted and the output is the same

#### Scenario: Hover at the declaration
- **WHEN** the tool is asked from an import line
- **THEN** the signature is that of the declaration, not an alias line

#### Scenario: Declaration outside the workspace
- **WHEN** the declaration is in a file the server of the call cannot hold (outside its root, for example a library of the TypeScript install)
- **THEN** no other server is started, and the hover is taken at the call site

#### Scenario: No definition
- **WHEN** the server returns no definition target
- **THEN** the output is the `no definition found` line

### Requirement: Callers
Callers SHALL come from call hierarchy (`textDocument/prepareCallHierarchy`, then `callHierarchy/incomingCalls`) asked at the declaration, after the dependent projects were opened. Two calls from one caller are one caller. A caller that is a file or module is shown as `(top level)`. When the server has no call hierarchy support, or prepare returns nothing (a type, interface or variable), or the engine's call hierarchy sees one project only and a reference lies in another, the line SHALL be `uses: <path>:<line>, …` with one reference of each of the first 5 files (path order) and `(+K)` for the files not shown. That reference is the first one that is not on an import line when the provider can tell import lines, else the first one.

#### Scenario: Call hierarchy
- **WHEN** the server supports call hierarchy and the symbol is a function
- **THEN** the callers are the enclosing functions of the call sites

#### Scenario: Fallback
- **WHEN** the server has no call hierarchy, or the symbol is an interface
- **THEN** the line starts with `uses:` and lists reference sites

#### Scenario: Uses skip imports
- **WHEN** the line is `uses:` and a file imports the symbol and uses it later
- **THEN** that file is shown at the later use, not at the import line

#### Scenario: Cross-package
- **WHEN** the callers are in another package of a monorepo that has no open file
- **THEN** the dependent project is opened first; an engine whose call hierarchy sees one project only gives `uses:`, any other lists the callers

### Requirement: Cheap on failure
A failed or unsupported hover, documentSymbol or call hierarchy request SHALL NOT fail the call; its part is left out or falls back. A cancel SHALL still stop the call.

#### Scenario: Hover fails
- **WHEN** the hover request returns an error
- **THEN** the signature line is the trimmed source line of the declaration
