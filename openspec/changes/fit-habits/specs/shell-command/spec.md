## ADDED Requirements

### Requirement: Outline of several files and folders
`groot outline` SHALL take one or more paths. A path that is a folder SHALL stand for its files at any depth that a provider with a language server claims, without the provider's test files and without files that `grep` leaves out (ignored files), in path order; a folder with no such file SHALL be an error line for that path (`no TS/JS files in <folder> (test files are left out; name one to outline it)`), with the other paths still answered. A test file named as a path SHALL be outlined. Each file SHALL get its own section in the form of outline "Output shape", sections in order and separated by one empty line. With more than one file and no `--depth`, the depth SHALL be 1. The sum of entry lines of all sections SHALL be at most 300: the first file is always shown (with its own line cap), and when the next file does not fit whole, the answer SHALL end with `+<K> more files → --offset <N>`, where N is the index of that file among all files (0-based) and K the files not shown. `--offset N` SHALL start the answer at file N. Files after the budget SHALL NOT be sent to the language server.

#### Scenario: A folder
- **WHEN** `groot outline src/tools` runs and the folder holds 3 TS files and one test file
- **THEN** 3 sections are printed in path order, each at depth 1, and the test file has none

#### Scenario: Shell expansion
- **WHEN** `groot outline src/a.ts src/b.ts` runs
- **THEN** two sections are printed, separated by an empty line, and the exit code is 0

#### Scenario: Over the budget
- **WHEN** a folder of 40 files is outlined and the first 25 files fill 290 entry lines
- **THEN** 25 sections are printed and the last line is `+15 more files → --offset 25`; running the same command with `--offset 25` prints the next files

#### Scenario: A bad path among good ones
- **WHEN** `groot outline src/nope.ts src/a.ts` runs
- **THEN** stdout holds the section of `src/a.ts`, stderr holds `groot: file not found: src/nope.ts`, and the exit code is 1

## MODIFIED Requirements

### Requirement: Commands
The package SHALL ship one bin, `groot`. Its commands are the one API of groot. `<place>` is `<file>`, `<file>:<line>` or `<file>:<line>:<col>` (see "Place of a name"). The commands SHALL be:
- `groot def <name> [<place>] [<name> [<place>] …] [--no-body] [--type] [--offset N]`: the definition of each name, with its source unless `--no-body` (see "Several names in def"). `--type` gives the definition of the type of the value. `--offset` pages the targets of one name and SHALL be a usage error with several names.
- `groot impl <name> [<place>] [--offset N]`: the implementations of an interface or a method.
- `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the symbol around each line (see "Symbol around a line").
- `groot refs <name> [<place>] [--offset N] [--limit N] [--snippets | --no-snippets] [--declaration]`: every use.
- `groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]`: a text search; hits in TS/JS files are shown under their enclosing symbol (see "Text search").
- `groot hover <name> [<place>]`: the type and the docs of a name.
- `groot brief <name> [<place>] [--body]`: what a symbol is and who uses it (see symbol-brief).
- `groot outline <file|folder> [<file|folder> …] [--depth N | --exports] [--offset N]`: the symbols of files (see "Outline of several files and folders"); `--exports`: only what each file exports (see outline "Exports view").
- `groot symbols <query> [--limit N]`: symbols by a part of the name.
- `groot check <file> [<file> …] [--severity error|warning|all]`: the errors and warnings of 1 to 20 files (see "Check files").
- `groot rename <old> <new> [<place>] [--dry-run]`: rename a symbol in every file.
- `groot mv <from> <to> [--dry-run]`: move a file and update every import, with the checks and refusals of file-move.
- `groot status`: the language servers groot finds (see "Status command").
- `groot instructions`: prints the instructions block (see "Shell instructions block").
- `groot --help` or `-h`: the help text, at most 45 lines, one example per command, the argument rule of `def`, the pattern flavor of `grep`, and one line that says the output is already capped (a cut line says how to read the rest, so `| head` is not needed) and that several groot commands can share one shell line with `;`. `groot --version`: the package version.

Each command SHALL print the text of the core operation it runs (read-tools, symbol-brief, outline, workspace-symbol, diagnostics, rename, file-move), unless this spec says otherwise. `refs`, `impl`, `hover`, `brief`, `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. `outline` MAY return data for the front-end (the file's lines and every symbol, the locals of functions kept) that it does not print.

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

### Requirement: Flags
Every argument that starts with `-` and is longer than one character SHALL be read as a flag, except after `--`: every later argument SHALL be positional (a `grep` pattern may start with `-`). Known flags: `-h`, `--help`, `--version`, `--no-body`, `--body`, `--type`, `--dry-run`, `--snippets`, `--no-snippets`, `--declaration`, `--exports`, `--depth N`, `--limit N`, `--offset N`, `--severity <error|warning|all>`, and for `grep` only `-F`/`--fixed`, `-i`/`--ignore-case`, `-w`/`--word`, `-n`/`--line-number` (accepted, no effect: lines are always numbered), `--tests`, `--files` (a value also as `--flag=value`). A short flag of `grep` given to another command SHALL be `unknown flag "<flag>"`, as typed. `--offset` takes an integer of 0 or more (0 is the first page, as no offset); the other integer flags take a positive one. A value outside the range a command allows (`--depth`, `--limit`) SHALL be an error that names the flag as typed and the range, for example `--depth: must be from 1 to 6`. A flag that the command does not take, an unknown flag, a missing or invalid value, `--snippets` together with `--no-snippets`, or `--exports` together with `--depth` SHALL be an error (exit 1), so a typo never turns a dry run into a write.

#### Scenario: Short flag is not a name
- **WHEN** `groot refs -n mergePath` runs
- **THEN** the error is `groot: unknown flag "-n"; run groot --help` and the exit code is 1

#### Scenario: Typo in dry run
- **WHEN** `groot rename a b --dryrun` runs
- **THEN** nothing is written and the exit code is 1

#### Scenario: Paging hint works as a flag
- **WHEN** a `groot refs` answer ends with `+39 more → --offset 30` and the agent runs the same command with `--offset 30` added
- **THEN** the next page is printed

#### Scenario: Offset zero
- **WHEN** `groot refs <name> --offset 0` runs
- **THEN** the output is the same as without `--offset`

#### Scenario: Pattern after --
- **WHEN** `groot grep --files -- -> src` runs
- **THEN** `->` is the pattern and `src` the path

#### Scenario: Unknown severity
- **WHEN** `groot check src/a.ts --severity fatal` runs
- **THEN** the error names the three allowed words and the exit code is 1

#### Scenario: Exports with depth
- **WHEN** `groot outline src --exports --depth 2` runs
- **THEN** the error is `groot: --exports and --depth cannot be used together` and the exit code is 1

### Requirement: Symbol around a line
`groot at <file>:<line>` SHALL print the smallest named symbol that holds the line, found in the language server's document symbols (what `outline` uses), with no text heuristics for the range. An optional `:column` after the line SHALL be accepted and ignored. A symbol SHALL count unless it has no name (the server names it in angle brackets, such as `<function>`) or it is a value (not a function, method, constructor, class, interface, type, enum or namespace) inside a function or inside a value; so locals and the properties of an object literal do not count, a top-level variable and a class field do. A test entry (outline "Test entries") counts. Among overlapping siblings the smallest range wins. There SHALL be no automatic widening: a one-line symbol is the answer.

The answer SHALL be a header line `<file>:<line>[,<line>…] → <kind> <name> (lines <a>-<b>)`, followed by ` in <kind> <name> (lines <c>-<d>)` naming the next symbol that counts around it (absent at the top level), with the file as typed and each symbol printed as `outline` prints it (a test entry as its name alone). Then the source:
- A symbol that the body rule of read-tools prints whole (at most 80 lines) SHALL be printed whole in the form of `def` (2-space prefix, no line numbers).
- A longer symbol SHALL be printed as a window. For each asked line L the window is lines L-20 to L+20 inside the symbol; when the largest node inside the symbol that holds L and has at most 80 lines (a local, an object or array literal, a callback, a place of a structure-only file) is not inside it, the window grows to hold that node, and when it is then over 80 lines, the window is that node. Windows of several asked lines that overlap or touch SHALL be merged. Before the first window, the symbol's lines from its first line to the line of its name (at most 3) SHALL be shown, unless the window holds them. Every shown line SHALL be `  <n>  <text>` (its 1-based number, the text cut at 200 characters with `…`). Each run of lines not shown SHALL be one line `  … lines <a>-<b>`; when the last shown line is before the symbol's end, that last gap line SHALL end with `; another place: groot at <file>:<line>`.
- With `--no-body`, the source line of the symbol's name.

A file with a line over 50000 characters (minified or bundled) SHALL be an error line for its place, saying so: its symbols are made-up short names and cost the language server seconds and memory, so the server is not asked.

Several places SHALL be answered in order; places inside the same symbol SHALL print it once, at the first of them, with every asked line in the header. Each of these SHALL be an error line for its place, with the others still answered: a place without a line (`give a line: groot at <file>:<line>`), a missing file (`file not found: <file>`), a line before 1 or past the end (`no line <n> in <file>: it has <count> lines`), a line outside every symbol (`line <n> of <file> is at the top level of the file, outside every symbol; see groot outline <file>`). groot SHALL NOT answer a neighbouring symbol for a top-level line.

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
- **THEN** stderr is `groot: line 1 of src/store.ts is at the top level of the file, outside every symbol; see groot outline src/store.ts`, stdout is empty, and the exit code is 1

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

#### Scenario: A large JSON object
- **WHEN** `groot at package.json:150` runs and line 150 is inside `dependencies` on lines 20-320
- **THEN** the answer is line 20, `  … lines 21-129`, lines 130 to 170 with their numbers, and `  … lines 171-320; another place: groot at package.json:<line>`

#### Scenario: A line in a test
- **WHEN** `groot at src/cart.test.ts:8` runs and line 8 is inside `it("adds an item", () => {…})` on lines 7-9 inside `describe("cart", …)` on lines 3-46
- **THEN** the header is `src/cart.test.ts:8 → it("adds an item") (lines 7-9) in describe("cart") (lines 3-46)`, followed by the three lines
