## MODIFIED Requirements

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
