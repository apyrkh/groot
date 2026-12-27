# Spec Delta

## MODIFIED Requirements

### Requirement: Test calls in the outline
The TS provider SHALL make a test entry of each callback whose server name is `<callee>(<title>) callback` or `<callee>() callback`, where the callee is `describe`, `it`, `test`, `suite`, `context` or `bench`, each optionally followed by one or more of `.only`, `.skip`, `.todo`, `.concurrent`, `.sequential`, `.fails`, `.fixme`, `.serial`, `.describe`, `.step`, or is one of the hooks `beforeAll`, `beforeEach`, `afterAll`, `afterEach`. This holds in any file, at the top level and inside function bodies. The shown name SHALL be `<callee>(<title>)` with the title as written in the source, cut at 300 characters with `…` (so a cut of the server never shows), and `<callee>()` for a hook. When the server gives no title (`it() callback`), the title SHALL be the first argument as written on the call's line when the call, that argument and the callback's start are on one line, else `…`.

#### Scenario: Forms of test calls
- **WHEN** a test file holds `describe`, `it`, `it.skip`, `test.only`, `test.describe`, `beforeEach` and a nested `describe` with a `function () {}` callback
- **THEN** each is a test entry with its range, the names are `describe("cart")`, `it("adds an item")`, `it.skip("skipped one")`, `test.only("only one")`, `test.describe("playwright style")`, `beforeEach()`, `describe("nested")`, and tsgo and typescript-language-server give the same outline

#### Scenario: Long title
- **WHEN** a test title has 160 characters, and another has 340
- **THEN** the first name shows the whole title, and the second its first 300 characters and `…`, the same on both engines

#### Scenario: Computed title
- **WHEN** a line is `it(name + " computed", () => {`
- **THEN** the name is `it(name + " computed")`

#### Scenario: Each table
- **WHEN** a file holds `test.each([[1, 2]])("adds %i", (a, b) => {…})` on lines 28-30 inside `describe("cart", …)`
- **THEN** the entry is `28-30  test.each("adds %i")` under `describe("cart")`, on both engines

## ADDED Requirements

### Requirement: Table and conditional test calls
A call `<callee>.<maker>(<arguments>)(<title>, …)`, with a test callee and the maker `each`, `for`, `skipIf`, `runIf`, `todoIf` or `if`, SHALL be a test entry `<callee>.<maker>(<title>)`, without the maker's arguments and with the title rules of "Test calls in the outline". Its range SHALL be the whole call, as the language server gives it. Text in a string or a comment SHALL NOT make an entry.

#### Scenario: Table and title over several lines
- **WHEN** `test.each([` starts on line 5, the table ends with `])(` on line 8, the title `"adds $a"` is alone on line 9 and the call ends on line 13
- **THEN** the entry is `5-13  test.each("adds $a")`, with no entry for the table's properties

#### Scenario: Table as a tagged template
- **WHEN** a call is written as `test.each` with a tagged template table, then `("adds $a", ({ a }) => {…})`
- **THEN** the entry is `test.each("adds $a")` with the range of the whole call

#### Scenario: Group with a table
- **WHEN** a file holds `describe.each([1, 2])("size %d", () => { test("fits", …) })` at the top level
- **THEN** the entry is `describe.each("size %d")` with `test("fits")` under it, and there is no entry `function <function>`

#### Scenario: Conditional test
- **WHEN** a file holds `test.skipIf(isCI)("needs a screen", () => {…})`
- **THEN** the entry is `test.skipIf("needs a screen")`

#### Scenario: Call in a string or a comment
- **WHEN** `test.each([1])("x", () => {})` is written inside a template string and inside a comment
- **THEN** there is no test entry for either

#### Scenario: Line inside a table test
- **WHEN** `groot at` gets a line in the table or in the callback of a `test.each` call, or `groot grep` finds a hit there
- **THEN** the answer names `test.each("<title>")` with the range of the call

### Requirement: Note on tests that may be missing
When the server gives no ranges for a possible table or conditional test call, the outline SHALL end with `(tests may be missing, see lines <a>, <b>: the language server gave no ranges for them)`, with at most 10 lines named. `--exports` SHALL NOT print it.

#### Scenario: Server without ranges
- **WHEN** a file has a possible `test.each` call on line 2 and the server does not support ranges of a position, or its request fails
- **THEN** the outline lists the other symbols and ends with `(tests may be missing, see line 2: the language server gave no ranges for them)`
