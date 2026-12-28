# symbol-brief Specification

## Purpose
The `brief` operation, reached as `groot brief`, answers "what is this symbol" in one call: definition, signature, first doc line, reference count and callers.

## Requirements

### Requirement: Output shape
The first line SHALL be `<symbol> — <kind>, <path>:<line>:<col>` for the declaration (the first definition target; paths relative to the workspace root, absolute when outside it); `<kind>, ` is left out when the kind is unknown, and ` (+N more definitions)` is added when the server returns more than one target. Then, each on its own line indented two spaces, the signature (the hover's first block on one line, at most 200 characters) and the first documentation line (at most 120 characters, no `@tag` lines, no markdown rule lines such as `---`); either is left out when there is none. The last line SHALL be `N refs in M files · callers: <path>:<line> <name>, … (+K)`: at most 5 callers sorted by path and position, `<line>` the first call site in that caller, `(+K)` the callers not shown. With no references it SHALL be `0 refs`. No definition SHALL print `no definition found for <symbol> at <line>:<col>`.

With `body: true`, the body SHALL be chosen and printed as for `def` (same symbol rule over the definition targets, same 60-line cap and cut line, same `(no body: …)` notes): the first line SHALL end with ` (lines <a>-<b>)`, its position SHALL be that of the symbol whose lines are shown (another definition target, or an overload's implementation), and the body lines SHALL take the place of the signature line, after the documentation line and before the refs line. The kind, documentation line and callers stay those of the first definition target.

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

#### Scenario: Brief with body
- **WHEN** `body` is true for a documented 12-line function with callers
- **THEN** the output is the header with `(lines a-b)`, the doc line, the 12 body lines, and the refs and callers line

#### Scenario: Brief body from another target
- **WHEN** `body` is true and the largest symbol is not at the first definition target (overload stubs before the implementation)
- **THEN** the header gives the position of the implementation, whose lines `(lines a-b)` and the body show

#### Scenario: Markdown rule is not the doc line
- **WHEN** the hover puts a markdown rule (`---`) between the signature block and the docs
- **THEN** the doc line is the first docs line after the rule, or none

### Requirement: Callers
Callers SHALL come from call hierarchy (`textDocument/prepareCallHierarchy`, then `callHierarchy/incomingCalls`) asked at the declaration, after the dependent projects were opened. Two calls from one caller are one caller. A caller that is a file or module is shown as `(top level)`; a call there inside a test is shown with the title of the test (at most 50 characters), and ` +N tests` when that caller has calls in more tests, counted by their place, since titles can be the same. References that are not calls and not on an import line (a function given as an argument, `typeof f`), on lines without a call, SHALL be named after the callers: ` · other uses: <path>:<line>, … (+K)`, at most 3. When the server has no call hierarchy support, or prepare returns nothing (a type, interface or variable), or the engine's call hierarchy sees one project only and a reference lies in another, the line SHALL be `uses: <path>:<line> <name>, …` with one reference of each of the first 5 files (path order) and `(+K)` for the files not shown. That reference is the first one that is not on an import line when the provider can tell import lines, else the first one. `<name>` is its enclosing name, chosen as in `refs`; it is left out when the reference has none.

#### Scenario: Call hierarchy
- **WHEN** the server supports call hierarchy and the symbol is a function
- **THEN** the callers are the enclosing functions of the call sites

#### Scenario: Fallback
- **WHEN** the server has no call hierarchy, or the symbol is an interface
- **THEN** the line starts with `uses:` and lists reference sites

#### Scenario: Uses skip imports
- **WHEN** the line is `uses:` and a file imports the symbol and uses it later
- **THEN** that file is shown at the later use, not at the import line

#### Scenario: Uses have names
- **WHEN** the line is `uses:` and a use is inside function `boot`
- **THEN** that item is `<path>:<line> boot`

#### Scenario: Cross-package
- **WHEN** the callers are in another package of a monorepo that has no open file
- **THEN** the dependent project is opened first; an engine whose call hierarchy sees one project only gives `uses:`, any other lists the callers

#### Scenario: A function given as an argument
- **WHEN** `isActive` is called in one function and `src/list.ts:5` has `items.filter(isActive)`
- **THEN** the line has the caller, then ` · other uses: src/list.ts:5`

#### Scenario: Calls in tests
- **WHEN** a function is called in two tests of one file
- **THEN** the file is one caller, `<path>:<line> test("<first title>") +1 test`

### Requirement: Cheap on failure
A failed or unsupported hover, documentSymbol or call hierarchy request SHALL NOT fail the call; its part is left out or falls back. A cancel SHALL still stop the call.

#### Scenario: Hover fails
- **WHEN** the hover request returns an error
- **THEN** the signature line is the trimmed source line of the declaration

### Requirement: Text mentions in files no server reads
`brief` SHALL add the note of read-tools "Text mentions in files no server reads" for the symbol name, with the same scan, the same wording and the same rule for a local (no note), after its other notes and before the warming note.

#### Scenario: Brief of a name used in Vue files
- **WHEN** `useCart` is declared in `src/cart.ts` and named in 2 `.vue` files
- **THEN** `groot brief useCart` ends with `(also 2 text mentions in 2 .vue files, not checked)`

### Requirement: Same completeness as references
`brief` SHALL count the same references as `refs` for the same place, uses under another name included, and SHALL end with the same notes for an incomplete answer (see read-tools "Notes for an incomplete answer").

#### Scenario: Default export used in another package
- **WHEN** a default export is used in another package under another name
- **THEN** `groot brief <name>` counts these uses

#### Scenario: Projects not searched
- **WHEN** `groot refs <name> <place>` ends with `not searched:` lines
- **THEN** `groot brief <name> <place>` ends with the same lines

### Requirement: Input of brief
The core SHALL offer the operation `brief` with the common position input of the read operations (`file`, `line` required; `symbol`, `column` optional) and an optional boolean `body` (default false), the same argument as on `def`. An agent reaches it as `groot brief` (see shell-command).

#### Scenario: Body
- **WHEN** `groot brief <name> --body` runs for a name with one match
- **THEN** the answer is the text of the operation with the body
