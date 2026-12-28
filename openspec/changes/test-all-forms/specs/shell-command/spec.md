# shell-command Specification Delta

## MODIFIED Requirements

### Requirement: Commands
The package SHALL ship one bin, `groot`. Its commands are the one API of groot. `<place>` is `<file>`, `<file>:<line>` or `<file>:<line>:<col>` (see "Place of a name"). The commands SHALL be:
- `groot def <name> [<place>] [<name> [<place>] …] [--no-body] [--type] [--offset N]`: the definition of each name, with its source unless `--no-body` (see "Several names in def"). `--type` gives the definition of the type of the value. `--offset` pages the targets of one name and SHALL be a usage error with several names.
- `groot impl <name> [<place>] [<name> [<place>] …] [--offset N]`: the implementations of each interface or method (see "Several names in refs, impl and hover").
- `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the symbol around each line (see "Symbol around a line").
- `groot refs <name> [<place>] [<name> [<place>] …] [--offset N] [--limit N] [--tests | --snippets | --no-snippets] [--declaration]`: every use of each name (see "Several names in refs, impl and hover"); `--tests`: only the uses in tests (see "Uses in tests").
- `groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]`: a text search; hits in TS/JS files are shown under their enclosing symbol (see "Text search").
- `groot hover <name> [<place>] [<name> [<place>] …]`: the type and the docs of each name (see "Several names in refs, impl and hover").
- `groot brief <name> [<place>] [<name> [<place>] …] [--body]`: what each symbol is and who uses it (see symbol-brief and "Several names in brief").
- `groot outline <file> [<file> …] [--depth N | --exports]`: the symbols of files (see "Outline of several files"); `--exports`: only what each file exports (see outline "Exports view").
- `groot symbols <query> [--limit N]`: symbols by a part of the name.
- `groot check <file> [<file> …] [--severity error|warning|all]`: the errors and warnings of the files (see "Check files").
- `groot rename <old> <new> [<place>] [--dry-run]`: rename a symbol in every file.
- `groot mv <from> <to> [--dry-run]`: move a file and update every import, with the checks and refusals of file-move.
- `groot status`: the language servers groot finds (see "Status command").
- `groot instructions`: prints the instructions block (see "Shell instructions block").
- `groot --help` or `-h`: the help text, at most 45 lines, one example per command, the argument rule of `def`, the pattern flavor of `grep`, and one line that says the output is already capped (a cut line says how to read the rest, so `| head` is not needed) and that several groot commands can share one shell line with `;`. `groot --version`: the package version.

Each command SHALL print the text of the core operation it runs (read-tools, symbol-brief, outline, workspace-symbol, diagnostics, rename, file-move), unless this spec says otherwise. `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. `outline` MAY return data for the front-end (the file's lines and every symbol, the locals of functions kept) that it does not print.

#### Scenario: Help
- **WHEN** `groot --help` runs
- **THEN** it prints at most 45 lines with one example line for each of `def`, `impl`, `at`, `grep`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv`, `instructions`, the line about capped output and `;`, and exits 0

#### Scenario: Help names every command
- **WHEN** the tests run
- **THEN** a test fails when a command of the command table has no line in the help text, or the help text names a command or a flag that the table has not

#### Scenario: Move a file
- **WHEN** `groot mv src/a.ts src/b.ts` runs in a fixture where two files import `./a`
- **THEN** the file is moved, both imports are updated, the output is the move text of file-move, and the exit code is 0

#### Scenario: Move refused
- **WHEN** `groot mv` targets a path that file-move refuses (for example an existing file)
- **THEN** nothing is written, the reason is on stderr, and the exit code is 1

#### Scenario: Same output as the tool
- **WHEN** `groot refs <name> <file>:<line>` runs
- **THEN** stdout is the references text of read-tools for that place, followed by a newline

#### Scenario: Type of a value
- **WHEN** `groot def cfg src/cli.ts:12 --type` runs and `cfg` is declared with an interface type
- **THEN** the answer points at the interface declaration, with its source

#### Scenario: Implementations
- **WHEN** `groot impl Shape` runs and two classes implement the interface
- **THEN** the answer starts with `Shape: 2 implementations` and the exit code is 0

#### Scenario: Hover of a local
- **WHEN** `groot hover count src/a.ts:12` runs and `count` is a local variable on line 12
- **THEN** the answer is the hover text of read-tools for that position

#### Scenario: Brief
- **WHEN** `groot brief mergePath` runs and one symbol has that name
- **THEN** the answer is the header, the signature, the doc line and the refs and callers line of symbol-brief

#### Scenario: References with the declaration and source lines
- **WHEN** `groot refs greet --declaration --snippets` runs on a name with 30 uses
- **THEN** the declaration is in the list and every reference has its source line

### Requirement: Symbol around a line
`groot at <file>:<line>` SHALL print the smallest named symbol that holds the line, found in the language server's document symbols (what `outline` uses), with no text heuristics for the range. An optional `:column` after the line SHALL be accepted and ignored. A symbol SHALL count unless it has no name (the server names it in angle brackets, such as `<function>`) or it is a value (not a function, method, constructor, class, interface, type, enum or namespace) inside a function or inside a value; so locals and the properties of an object literal do not count, a top-level variable and a class field do. A test entry (outline "Test entries") counts. Among overlapping siblings the smallest range wins. There SHALL be no automatic widening: a one-line symbol is the answer.

The answer SHALL be a header line `<file>:<line>[,<line>…] → <kind> <name> (lines <a>-<b>)`, followed by ` in <kind> <name> (lines <c>-<d>)` naming the next symbol that counts around it (absent at the top level; for a test entry the next test entry or symbol with a plain name, not a callback such as `rows.forEach() callback`), with the file as typed and each symbol printed as `outline` prints it (a test entry as its name alone). Then the source:
- A symbol that the body rule of read-tools prints whole (at most 80 lines) SHALL be printed whole in the form of `def` (2-space prefix, no line numbers).
- A longer symbol SHALL be printed as a window. For each asked line L the window is lines L-20 to L+20 inside the symbol; when the largest node inside the symbol that holds L and has at most 80 lines (a local, an object or array literal, a callback, a place of a structure-only file) is not inside it, the window grows to hold that node, and when it is then over 80 lines, the window is that node. Windows of several asked lines that overlap or touch SHALL be merged. Before the first window, the symbol's lines from its first line to the line of its name (at most 3) SHALL be shown, unless the window holds them. Every shown line SHALL be `  <n>  <text>` (its 1-based number, the text cut at 200 characters with `…`). Each run of lines not shown SHALL be one line `  … lines <a>-<b>`; when the last shown line is before the symbol's end, that last gap line SHALL end with `; another place: groot at <file>:<line>`.
- With `--no-body`, the source line of the symbol's name.

A file with a line over 50000 characters (minified or bundled) SHALL be an error line for its place, saying so: its symbols are made-up short names and cost the language server seconds and memory, so the server is not asked.

Several places SHALL be answered in order; places inside the same symbol SHALL print it once, at the first of them, with every asked line in the header. Each of these SHALL be an error line for its place, with the others still answered: a place without a line (`give a line: groot at <file>:<line>`), a missing file (`file not found: <file>`), a line before 1 or past the end (`no line <n> in <file>: it has <count> lines`).

A line of the file that no symbol holds SHALL be an answer, not an error: `<file>:<line> → top level, outside every symbol`, then the line itself, trimmed and cut at 120 characters, when it is not empty. groot SHALL NOT answer a neighbouring symbol for such a line. When the server gave no ranges for possible tests of the file, the answer SHALL end with the note of ts-provider "Note on tests that may be missing".

#### Scenario: A line in a method
- **WHEN** `groot at src/store.ts:10` runs and line 10 is a local inside method `add` of class `Store`
- **THEN** the header is `src/store.ts:10 → method add (lines 9-13) in class Store (lines 6-14)`, followed by the method's source, and the exit code is 0

#### Scenario: A one-line arrow function
- **WHEN** line 11 declares `const clean = (p: string) => …` inside method `add`
- **THEN** the header is `src/store.ts:11 → function clean (lines 11-11) in method add (lines 9-13)`

#### Scenario: Two lines in one symbol
- **WHEN** `groot at src/store.ts:10 src/store.ts:12` runs and both lines are in `add`
- **THEN** one answer is printed, with the header `src/store.ts:10,12 → method add (lines 9-13) in class Store (lines 6-14)`

#### Scenario: Top-level line
- **WHEN** `groot at src/store.ts:1` runs and line 1 is an import
- **THEN** stdout is `src/store.ts:1 → top level, outside every symbol` and the import line under it, stderr is empty, and the exit code is 0

#### Scenario: Bad places among good ones
- **WHEN** `groot at src/nope.ts:3 src/store.ts:99 src/store.ts:10` runs on a 24-line file
- **THEN** stdout holds the answer for line 10, stderr holds `groot: file not found: src/nope.ts` and `groot: no line 99 in src/store.ts: it has 24 lines`, and the exit code is 1

#### Scenario: A line in the JSX of a long component
- **WHEN** `groot at src/Page.tsx:100` runs, `function Page` holds lines 5-246, and line 100 is in its returned JSX, outside every inner node
- **THEN** the header is `src/Page.tsx:100 → function Page (lines 5-246)`, then `  5  export function Page(…) {`, `  … lines 6-79`, lines 80 to 120 with their numbers, and `  … lines 121-246; another place: groot at src/Page.tsx:<line>`, on both TS engines

#### Scenario: A line in a long local array
- **WHEN** line 20 of that component is inside `const columns = [ … ]` on lines 11-42
- **THEN** the window is lines 5-42, numbered, followed by `  … lines 43-246; another place: groot at src/Page.tsx:<line>`

#### Scenario: Two lines far apart
- **WHEN** `groot at src/Page.tsx:100 src/Page.tsx:200` runs
- **THEN** one answer with the header `src/Page.tsx:100,200 → function Page (lines 5-246)` shows two windows with a gap line between them

#### Scenario: A short symbol
- **WHEN** the symbol around the line has 70 lines
- **THEN** it is printed whole, with no numbers and no gap line

#### Scenario: A large JSON array
- **WHEN** `groot at files.json:150` runs and line 150 is a string inside the array `files` on lines 20-322
- **THEN** the answer is line 20, `  … lines 21-129`, lines 130 to 170 with their numbers, and `  … lines 171-322; another place: groot at files.json:<line>`

#### Scenario: A test in a loop
- **WHEN** line 13 is in `test(…)` inside `[1, 2].forEach((n) => {…})` inside `describe("sizes")` on lines 10-16
- **THEN** the header ends with ` in describe("sizes") (lines 10-16)`

#### Scenario: Tests without ranges
- **WHEN** the server gives no ranges and `groot at` names a line with `test("named", check);`
- **THEN** the answer ends with the note that tests may be missing

#### Scenario: A line in a test
- **WHEN** `groot at src/cart.test.ts:8` runs and line 8 is inside `it("adds an item", () => {…})` on lines 7-9 inside `describe("cart", …)` on lines 3-46
- **THEN** the header is `src/cart.test.ts:8 → it("adds an item") (lines 7-9) in describe("cart") (lines 3-46)`, followed by the three lines

### Requirement: Output and exit codes
stdout SHALL carry the answer only. An error SHALL go to stderr, as every line of the error text (one line; two when the error ends with the text of a source line; a refused move also lists the lines that still name the old path), each starting with `groot: `, with nothing for it on stdout. Every path that groot prints (in an answer, a list, a note or an error) SHALL be relative to the working directory, as the paths in the arguments are; a path outside the workspace root SHALL be absolute. The core SHALL print paths this way itself: no pass over finished text SHALL rewrite them. A call with several targets (`def` with several names, `at` with several places) SHALL answer each target in order, with one empty line between the answers on stdout, and the error lines of each failed target on stderr; the other targets SHALL still be answered. Logs SHALL be off unless `GROOT_LOG` is set. Exit codes SHALL be: 0 for an answer, 1 for an error, 2 when a name has several matches and groot printed the list instead of an answer, 3 when `groot check` listed at least one diagnostic of severity error (still an answer: the text is the same), 128 plus the signal number when a signal stopped `rename` or `mv` (see file-writes). For `groot grep`, no hit is an answer: stdout `no hits`, exit 0 (an agent's shell tool reports a non-zero exit as a failure). With several targets: 1 when at least one failed, else 2 when at least one printed a list, else 0. `groot check` exits 0 when the answer lists no error (clean, or only warnings, info or hints, also with `--severity warning|all`), and 3 when it lists at least one error. As with several targets, it exits 1 when at least one file has no answer (not found, a failed server): the reason of each such file goes to stderr as an error line (`groot: <path> — <reason>`), as for a failed target of `def`, and the answered files stay on stdout. 1 wins over 3. A file that is `not finished` gives neither 1 nor 3 by itself. Apart from `check`, the exit code speaks of groot's call, not of the code.

#### Scenario: Missing file
- **WHEN** `groot outline nope.ts` runs and the file does not exist
- **THEN** stderr is exactly one line, `groot: file not found: nope.ts`, stdout is empty, and the exit code is 1

#### Scenario: Unknown name
- **WHEN** `groot refs noSuchName` runs
- **THEN** stderr is one line that names `groot symbols` as the next step, and the exit code is 1

#### Scenario: Error with the line text
- **WHEN** `groot refs greet src/a.ts:40` runs and no `greet` is within 3 lines of line 40
- **THEN** stderr is two lines, each starting `groot: `: the error with `groot symbols greet` as the next step, and the text of line 40

#### Scenario: Tool error from a subfolder
- **WHEN** `groot mv greet.ts ../body.ts` runs in `src/lib` and `src/body.ts` exists
- **THEN** stderr names the path as `../body.ts`, not `src/body.ts`

#### Scenario: Answer from a subfolder
- **WHEN** `groot refs greet` runs in `src/lib`, and `greet` is used in `src/lib/greet.ts` and `src/app.ts`
- **THEN** the answer names the files as `greet.ts` and `../app.ts`

#### Scenario: Rename with more importing packages than one run loads
- **WHEN** 14 packages import a function of `pkg-00`, the root has no tsconfig, and `groot rename makeThing makeStuff packages/pkg-00/src/index.ts:1` runs
- **THEN** stderr is one line that starts `groot: rename not started, nothing written:`, names the 2 files left out and `--dry-run`, and names neither a repeat nor an MCP tool; the exit code is 1, and no file changed

#### Scenario: Several targets, one failed
- **WHEN** `groot at src/store.ts:19 nope.ts:1 src/store.ts:1 --no-body` runs and line 1 is an import
- **THEN** stdout holds the answer for line 19 and the top-level answer for line 1, stderr is one line that starts `groot: ` (the missing file), and the exit code is 1

#### Scenario: Check with errors
- **WHEN** `groot check src/cli.ts` runs and the file has one type error
- **THEN** stdout lists the error and the exit code is 3

#### Scenario: Check with a missing file
- **WHEN** `groot check src/broken.ts src/nope.ts` runs, the first file has one type error and the second does not exist
- **THEN** stdout lists the error, stderr is one line `groot: src/nope.ts — file not found`, and the exit code is 1

## ADDED Requirements

### Requirement: Uses in tests
`groot refs <name> --tests` SHALL list only the direct uses in test files, and in test calls of other files, under their file. Each test with a use SHALL be one line, `  <a>-<b>  <title>`, with the range of its call. A hook SHALL name the group around it. `test.step` counts as its test. A last line SHALL say that only direct uses are listed. Without `--tests` the answer of `refs` SHALL NOT change.

#### Scenario: Tests of a function
- **WHEN** `groot refs add --tests` runs, `test("adds twice")` on lines 5-8 uses `add` two times, and a helper `make` of the same file uses it on line 12
- **THEN** the file is followed by `  5-8  test("adds twice")` and `  outside every test: make 12:10`, and its import is not shown

#### Scenario: A hook
- **WHEN** the use is in `beforeEach(…)` on lines 4-6 inside `describe("cart")`
- **THEN** the line is `  4-6  beforeEach() in describe("cart")`

#### Scenario: Suite in a file of another name
- **WHEN** `src/contract.ts` is no test file, and holds a use inside `it("keeps order", …)` and one in an exported function
- **THEN** only the first is listed, under `src/contract.ts`

### Requirement: Uses outside every test
With `--tests`, the uses in a test file outside every test, also right in a `describe`, SHALL be one line `  outside every test: ` with their positions after the enclosing function, as in `refs`. Imports SHALL NOT count as uses; the test files that only import the name SHALL be one line `only imported in <file>, …`, at most 5 named.

#### Scenario: A helper of the tests
- **WHEN** a function `make` right in a `describe` uses the name on line 12
- **THEN** the line is `  outside every test: make 12:10`

#### Scenario: Only an import
- **WHEN** a test file imports the name and does not use it
- **THEN** the answer has the line `only imported in <file>`, and the file does not count in the header

### Requirement: Header and pages of uses in tests
With `--tests` the header SHALL be `<name>: <n> uses in <m> test files`, or start with `<name>: no test uses it directly` when no test has a use. Several names, places, `--limit`, `--offset` (in uses) and the notes about files not searched SHALL work as in `refs`. `--snippets` or `--declaration` with `--tests` SHALL be a usage error.

#### Scenario: No test
- **WHEN** the name has 4 references and none is in a test file
- **THEN** the answer is `<name>: no test uses it directly (4 refs in all)` and the line about direct uses, with exit code 0

#### Scenario: Pages
- **WHEN** there are more uses than `--limit`
- **THEN** the header ends with ` (showing <a>-<b>)` and the page with `+<k> more → --offset <n>`
