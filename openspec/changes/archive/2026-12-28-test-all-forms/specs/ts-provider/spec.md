# ts-provider Specification Delta

## MODIFIED Requirements

### Requirement: Test calls in the outline
Every call with a title of `describe`, `it`, `test`, `suite`, `context`, `bench`, `xdescribe`, `fdescribe`, `xit`, `fit` or `xtest`, with any of `.only`, `.skip`, `.todo`, `.concurrent`, `.sequential`, `.fails`, `.failing`, `.fixme`, `.serial`, `.describe`, `.step`, SHALL be a test entry, whatever its callback: written in place, wrapped, named or missing, with options before or after it. So SHALL a call of `beforeAll`, `beforeEach`, `afterAll` or `afterEach` with an argument, also as a member of `test` or `it` (`test.beforeEach(…)`), and of `before` or `after` when the name is the runner's own and the call holds a function or has one name as its only argument. A wrapper, options or a callback SHALL NOT be an entry. Both engines SHALL agree.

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

#### Scenario: Callback that is not written in place
- **WHEN** a file holds `test("wrapped", wrap(() => {…}))` on lines 3-5, `test("named", check);`, `it.todo("later");`, `test("options", { timeout: 5 }, check);` and `beforeEach(reset);`
- **THEN** the entries are `3-5  test("wrapped")`, `test("named")`, `it.todo("later")`, `test("options")` and `beforeEach()`, each with the range of its call, and there is no entry for `wrap` or `timeout`

#### Scenario: Short names, failing tests and other hooks
- **WHEN** a test file holds `xit("a", f)`, `fdescribe("b", f)`, `test.failing("c", f)`, `test.beforeEach(f)`, `before(() => {})` and `after(reset)`
- **THEN** each is an entry; `before(a, b)` and `after({ a: 1 })` are none

#### Scenario: Title on its own line
- **WHEN** `test(` is on line 6, the title on line 7, `() => {},` on line 8 and `);` on line 9
- **THEN** the range is `6-9`

#### Scenario: Against the TypeScript parser
- **WHEN** the tests run
- **THEN** a test compares the outline of each of this repo's test files with the test calls that the TypeScript parser finds: count, title and range are equal, on both engines

### Requirement: Note on tests that may be missing
When the server gives no ranges for a possible test call, the outline SHALL end with `(tests may be missing, see lines <a>, <b>: the language server gave no ranges for them)`, with at most 10 lines named. `--exports` SHALL NOT print it.

#### Scenario: Server without ranges
- **WHEN** a file has a possible `test.each` call on line 2 and the server does not support ranges of a position, or its request fails
- **THEN** the outline lists the other symbols and ends with `(tests may be missing, see line 2: the language server gave no ranges for them)`

## ADDED Requirements

### Requirement: Range and name of a test call
The range of a test entry SHALL be the whole call, as the language server gives it. Its name SHALL come from the source, on one line: `<callee>(<title>)`, the title cut at 300 characters with `…`, and `<callee>()` for a hook.

#### Scenario: Range of the call
- **WHEN** a test has its title and its callback on lines of their own
- **THEN** the range starts at the line of `test(` and ends at the line of its `)`

### Requirement: Calls that are no test
A call SHALL NOT be a test entry when it is a member of another value (`regex.test("x")`), has another method after the runner's name (`test.use(…)`, `test.extend(…)`, `describe.configure(…)`), has no title (`test(() => {})`), or gives a reason in place of a body (`test.skip(isMobile, "reason")`).

#### Scenario: Members and other methods
- **WHEN** a file holds `/re/.test("x")`, `obj.it("x", () => {})`, `test.use({ a: 1 })`, `const t = test.extend({})`, `describe.configure({ mode: "serial" })`, `test(() => {})` and `test.skip(isMobile, "reason")`
- **THEN** none of them is an entry

#### Scenario: Text
- **WHEN** `test("x", check)` stands in a string, a template string, a comment or JSX text
- **THEN** there is no entry

### Requirement: Own names that look like a test runner
A name that is declared around the call or is a parameter of a function or method around it (`const context = (id) => …`, `(it) => it("x")`) is no test runner: its calls SHALL be entries only with a literal title and a function written in the call. The same holds for a name from a module that is no known runner outside test files, and in every file for `xit`, `fit` and the like. `<base>.extend(…)` makes a runner.

#### Scenario: Helper with a runner's name
- **WHEN** a file declares `const context = (id: string, name: string) => …` and calls `context("c-1", "home")`, or holds `names.map((it) => it("x"))`
- **THEN** there is no entry for these calls

#### Scenario: Predicate with a runner's name in a source file
- **WHEN** a source file holds `function filter<T>(xs: T[], test: Pred<T>) { return xs.filter((x, i) => test(x, i)); }`, a method with a parameter `test`, or `for (const [name, test] of checks) { test(name, ctx); }`
- **THEN** there is no entry

#### Scenario: Own wrapper of a runner
- **WHEN** a file declares `function test(name: string, run: () => void)` and calls `test("works", () => {…})`
- **THEN** the call is an entry `test("works")`

#### Scenario: Extended runner
- **WHEN** a file declares `const test = base.extend({…})` and calls `test("opens", check)`
- **THEN** the call is an entry `test("opens")`

### Requirement: Where a declared runner name holds
A declaration of a runner's name SHALL count only in the part of the file where it holds, and only when the server's ranges show it as code: a comment `// let it crash` declares nothing.

#### Scenario: A word in a comment, a local of one test
- **WHEN** a file with global runners holds `// let it crash`, or `const test = make()` inside one test body
- **THEN** every other `it("x", check)` and `test("y", check)` of the file is an entry
