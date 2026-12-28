# shell-command Specification

## Purpose
The `groot` command line is the one API of groot: find uses, read a definition, outline a file, find symbols, search text, check files, rename a symbol and move a file, addressed by a symbol name, with one short answer per call. An agent sends it in a shell (the `groot` bin).

## Requirements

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

Each command SHALL print the text of the core operation it runs (read-tools, symbol-brief, outline, workspace-symbol, diagnostics, rename, file-move), unless this spec says otherwise. `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. The workspace root is that of "Workspace root". `outline` MAY return data for the front-end (the file's lines and every symbol, the locals of functions kept) that it does not print.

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
- **WHEN** 106 packages import a function of `pkg-000`, the root has no tsconfig, and `groot rename makeThing makeStuff packages/pkg-000/src/index.ts:1` runs
- **THEN** stderr is one line that starts `groot: rename not started, nothing written:`, gives the count of the files left out, names up to 5 of them and `--dry-run`, and does not say to repeat the command; the exit code is 1, and no file changed

#### Scenario: Several targets, one failed
- **WHEN** `groot at src/store.ts:19 nope.ts:1 src/store.ts:1 --no-body` runs and line 1 is an import
- **THEN** stdout holds the answer for line 19 and the top-level answer for line 1, stderr is one line that starts `groot: ` (the missing file), and the exit code is 1

#### Scenario: Check with errors
- **WHEN** `groot check src/cli.ts` runs and the file has one type error
- **THEN** stdout lists the error and the exit code is 3

#### Scenario: Check with a missing file
- **WHEN** `groot check src/broken.ts src/nope.ts` runs, the first file has one type error and the second does not exist
- **THEN** stdout lists the error, stderr is one line `groot: src/nope.ts — file not found`, and the exit code is 1

### Requirement: Flags
Every argument that starts with `-` and is longer than one character SHALL be read as a flag, except after `--`: every later argument SHALL be positional (a `grep` pattern may start with `-`). Known flags: `-h`, `--help`, `--version`, `--no-body`, `--body`, `--type`, `--dry-run`, `--snippets`, `--no-snippets`, `--declaration`, `--exports`, `--depth N`, `--limit N`, `--offset N`, `--severity <error|warning|all>`, and for `grep` only `-F`/`--fixed`, `-i`/`--ignore-case`, `-w`/`--word`, `-n`/`--line-number` (accepted, no effect: lines are always numbered), `--files`; `--tests` for `grep` and `refs` (a value also as `--flag=value`). A short flag of `grep` given to another command SHALL be `unknown flag "<flag>"`, as typed. `--offset` takes an integer of 0 or more (0 is the first page, as no offset); the other integer flags take a positive one. A value outside the range a command allows (`--depth`, `--limit`) SHALL be an error that names the flag as typed and the range, for example `--depth: must be from 1 to 6`. A flag that the command does not take, an unknown flag, a missing or invalid value, `--snippets` together with `--no-snippets`, or `--exports` together with `--depth` SHALL be an error (exit 1), so a typo never turns a dry run into a write.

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
- **WHEN** `groot outline src/a.ts --exports --depth 2` runs
- **THEN** the error is `groot: --exports and --depth cannot be used together` and the exit code is 1

### Requirement: Name resolution
A command that takes a `<name>` SHALL find the place as follows:
- With `file:line`: that place, by the usual line and ±3 lines search.
- With a file and no line: the declarations of the name in that file (from the workspace symbol search). If the file has none, the matches of the name in the file in order, at most 200, each resolved by the language server to its definition; a match the server does not resolve (for example in a comment or a string) SHALL be skipped. Matches that resolve to the same definition SHALL count as one match. A name is a whole word by the characters the language provider says make up names (`$` and `_` for TypeScript and JavaScript; letters, digits and `_` when the provider says nothing). If none resolves, the error says so and asks for `file:line`; when the file has more than 200 matches, the error SHALL say that only the first 200 were checked and ask for `file:line`, and it SHALL NOT say that the name has no use in the file. When some resolve and the file has more than 200 matches, the result SHALL be the list (never one match), with the cut header.
- With no file: the workspace symbol search, kept to exact matches of the name, all of them whatever the limit of the tool text. Several entries with the same name in the same file SHALL count as one match only when they are one symbol (see "Same name twice in one file").
- When the server's answer was cut inside the exact matches (the tool says so in its data: the answer is at the engine's cap and ends on the name, or, for an engine that joins the answers of several projects, holds the name anywhere; or the name comes after the first 500 matches; or, in a root with no project config, files that hold the name stayed closed at the open-file limit), the result SHALL be the list with the cut header, for any command, even with one match; no command runs from it, so `rename` writes nothing. With no match in the cut answer the error SHALL say so and not claim there is no symbol. With a file and no line, a cut answer SHALL not be used for the declarations of the file. For a dotted name with a file and no line after a cut answer, the declarations found in the file SHALL be listed with the cut header; with none found, the error SHALL say the search was cut and ask for `file:line`.
- One match: run it. No match: an error.
- Several matches: see "Never guess" and "Ranking and list".

#### Scenario: Comment before the declaration
- **WHEN** a file mentions `run` in a comment on line 2 and declares `function run` on line 5, and `groot def run <file>` runs
- **THEN** the definition at line 5 is printed

#### Scenario: Used, not declared, in the file
- **WHEN** `groot refs joinPath src/app.js` runs and `src/app.js` only imports and calls `joinPath`
- **THEN** the references of the imported `joinPath` are printed

#### Scenario: One match by name
- **WHEN** `groot refs sumAll` runs and one symbol has that name
- **THEN** its references are printed with exit code 0

#### Scenario: More than 100 exact matches
- **WHEN** a name has 130 declarations in 130 files and `groot refs <name>` runs
- **THEN** the list starts with `130 matches for "<name>"; run one:` and the exit code is 2

#### Scenario: Cut answer
- **WHEN** the server's answer was cut inside the exact matches of a name and `groot rename <name> <new>` runs
- **THEN** nothing is written, the list starts with `at least <n> matches for "<name>"; the search was cut, so more may exist; run one:`, and the exit code is 2

#### Scenario: Use after many comment mentions
- **WHEN** a file mentions a name in 30 comment lines and uses it after them, and `groot refs <name> <file>` runs
- **THEN** the references are printed

#### Scenario: More matches in the file than the bound
- **WHEN** a file holds 205 comment mentions of a name before its first use and `groot refs <name> <file>` runs
- **THEN** stderr is `groot: checked only the first 200 matches of "<name>" in <file>; give <file>:<line>` and the exit code is 1

### Requirement: Ranking and list
When a name has several matches, each SHALL get a tier from the language provider: 1 for an exported top-level declaration outside test files, 2 for any other declaration outside test files (members, non-exported names), 3 for a match in a test file. A provider without the hook SHALL give every match tier 2. Matches SHALL be ordered by tier, then by path, then by line. The list SHALL start with one line `<n> matches for "<name>"; run one:` (`at least <n> matches for "<name>"; the search was cut, so more may exist; run one:` when the search was cut), then print one ready command per match, with the user's flags kept, followed by `# <name as found>`, at most 5 lines. When more matches exist, one last line SHALL say how many and how many are in tests, and how to narrow: `+<n> more (<t> in tests): add a file, e.g. groot <cmd> <name> <file>`.

#### Scenario: Many matches
- **WHEN** a name has 12 matches, 4 outside tests and 8 in test files
- **THEN** the 4 non-test matches come first, 5 command lines are printed, then `+7 more (7 in tests): add a file, e.g. groot refs Context <file>`, and the exit code is 2

#### Scenario: Ready command runs
- **WHEN** the agent runs one printed command as it is
- **THEN** it answers with exit code 0

### Requirement: Never guess
groot SHALL never choose among several matches, for any command (`refs`, `def`, `rename`), whatever the tiers, with one exception: "Declaration first", for the read commands it names (one top-level declaration and only members). Several matches SHALL otherwise print the list (see "Ranking and list") and exit 2, with nothing written. One symbol seen through two checkouts is one match (see "Worktree copies in name lookup"), not a choice. With a file and no line, several declarations of the name in that file, or matches in that file that resolve to more than one definition, SHALL be listed the same way. `rename` SHALL never use the exception: a write needs an exact target. `mv` takes paths only (see file-move).

#### Scenario: One exported, one local
- **WHEN** `HonoRequest` is an exported class in `src/request.ts` and a non-exported type in `src/client/types.ts`, and `groot refs HonoRequest` runs
- **THEN** both ready commands are listed, `groot refs HonoRequest src/request.ts:<line>` first, nothing else is printed, and the exit code is 2

#### Scenario: Two exported
- **WHEN** a name is exported in two non-test files and `groot def <name>` runs
- **THEN** both ready commands are listed and the exit code is 2

#### Scenario: Only in tests
- **WHEN** every match of a name is in test files
- **THEN** the list is printed and the exit code is 2

#### Scenario: Rename with one exported match and a test match
- **WHEN** a name is exported in one source file and declared again in a test file, and `groot rename <name> <new>` runs
- **THEN** nothing is written, both ready commands are listed, the source match first, and the exit code is 2

#### Scenario: Rename of a declaration with members
- **WHEN** a name is one top-level function and one interface property, and `groot rename <name> <new>` runs
- **THEN** nothing is written, both ready commands are listed, and the exit code is 2

### Requirement: Shell instructions block
`groot instructions` SHALL print the instructions block from the one source that agent-guide defines. `groot --help` SHALL use the same line shape (form, ` - `, description) where it fits its 45 lines.

#### Scenario: Printed block
- **WHEN** `groot instructions` runs
- **THEN** stdout equals `skills/groot/shell-instructions.md` and the exit code is 0

#### Scenario: MCP form
- **WHEN** `groot instructions --mcp` runs
- **THEN** the error is `groot: unknown flag "--mcp"; run groot --help`, stdout is empty, and the exit code is 1

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** the printed block passes the shape test of agent-guide ("Block shape")

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** the printed block is within the token budget of agent-guide ("Block budget")

### Requirement: Installation
The package SHALL be `@apyrkh/groot`. A global install (`npm i -g @apyrkh/groot` or `bun add -g @apyrkh/groot`) SHALL put `groot` on PATH, and no other command. `npx -y @apyrkh/groot <command>` and `bunx @apyrkh/groot <command>` SHALL run a command with no install. The README SHALL show the global install, the `npx` and `bunx` forms, and the instructions block.

#### Scenario: Packed bins
- **WHEN** the package is packed and installed globally into an empty prefix
- **THEN** `groot --version` and `groot --help` run and exit 0, and no `groot-mcp` command is installed

#### Scenario: No install
- **WHEN** `npx -y -p <packed tarball> groot def greet` or the `bunx` form runs in a copy of the single fixture with an empty home and empty caches
- **THEN** the answer is the definition of `greet` and the exit code is 0

### Requirement: Output locked
The help text, the list, the errors, the `instructions` output and the text of every command SHALL be locked by golden tests: the goldens of the shell front-end and of the core operations.

#### Scenario: Golden change
- **WHEN** a change alters one of these outputs and the golden file is not updated
- **THEN** a test fails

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

### Requirement: Several names in def
`groot def` SHALL take several names: `groot def <name> [<place>] [<name> [<place>] …]`. The first argument SHALL be a name. Each later argument SHALL be the place of the name before it when its text has a path separator or ends in `:<line>` or `:<line>:<col>`; otherwise it SHALL be a name. The rule SHALL look only at the text of the argument, never at the disk, so the same command means the same thing in every folder. A file in the working directory is written with `./` (`./build.ts`) or with a line. A name never holds a `/` or a `:`, so the rule never reads a name as a place. A place that does not follow a name (a place after a place) SHALL be a usage error before any call. When a name has no symbol and a file of that name exists in the working directory, the error SHALL add how to write the file (`; for the file, write ./<name>`). The help SHALL state this rule.

Each name SHALL be resolved and answered in order, exactly as a single `groot def` of it would answer (same text, same list with ready commands, same error lines), all in one call with one language server start. `--no-body` and `--type` SHALL apply to every name.

#### Scenario: Names, a file and a list
- **WHEN** `groot def greet urlOf src/client/types.ts mergePath --no-body` runs and `mergePath` has two matches
- **THEN** stdout is the answer of `groot def greet --no-body`, an empty line, the answer of `groot def urlOf src/client/types.ts --no-body`, an empty line, and the list for `mergePath`; the exit code is 2

#### Scenario: Dotted and `$` names
- **WHEN** `groot def Store.add '$state' run src/x.ts:7` runs
- **THEN** `Store.add` and `$state` are names, and `src/x.ts:7` is the place of `run`

#### Scenario: A name equal to a file name
- **WHEN** `groot def run build` runs and a file `build` exists in the working directory
- **THEN** `build` is a second name; `groot def run ./build` makes it the file of `run`

#### Scenario: A file name without a slash
- **WHEN** `groot def run index.ts` runs, `index.ts` exists and no symbol is named `index.ts`
- **THEN** stdout is the answer for `run`, stderr is `groot: no symbol named "index.ts"; try: groot symbols ts; for the file, write ./index.ts`, and the exit code is 1

#### Scenario: A folder is not a file
- **WHEN** `groot def compile build` runs and `build` is a folder
- **THEN** `build` is a second name

#### Scenario: A dotted name that ends like a file name
- **WHEN** `groot def event.ts` or `groot def run event.ts` runs
- **THEN** `event.ts` is a name (member `ts` of `event`), whether or not a file `event.ts` exists

#### Scenario: A missing file
- **WHEN** `groot def run src/nope.ts:3` runs and `src/nope.ts` does not exist
- **THEN** stderr is `groot: file not found: src/nope.ts` and the exit code is 1

#### Scenario: An unknown name among others
- **WHEN** `groot def noSuchName greet` runs
- **THEN** stdout is the answer for `greet`, stderr is the `no symbol named "noSuchName"` line, and the exit code is 1

#### Scenario: Offset with several names
- **WHEN** `groot def greet urlOf --offset 5` runs
- **THEN** the result is a usage error and no name is looked up

### Requirement: One-shot load budget and notes
The shell command serves one call and exits, so it SHALL load per call up to 100 projects per workspace-wide search, 100 files in the dependents step and 200 open documents per server. Anything beyond SHALL stay marked: a name search that left holders unloaded SHALL be cut (the list, never a write), and a rename or move that left users of the name unsearched SHALL refuse and write nothing. A note or an error SHALL NOT tell the agent to repeat the command; it SHALL say what was not covered and what the agent can do: search the named files as text, a longer query, `--dry-run` for the known edits, a change by hand, or a place. `groot check` SHALL wait up to 30 s for the type check of a file.

#### Scenario: A name used in 30 packages
- **WHEN** 30 packages import a function declared in one package, none has a root config, and `groot refs <name>` runs
- **THEN** the references are printed with exit code 0, and `groot rename <name> <new>` renames every importer

#### Scenario: More importing packages than the budget
- **WHEN** 106 packages import the function, and `groot rename <name> <new> <file>:<line>` runs
- **THEN** stderr is one line, `groot: rename not started, nothing written: <N> files use "<name>" in projects that are not loaded: <files>. Use --dry-run for the edits known now and change the rest by hand`, the exit code is 1, and no file changed; `groot rename <name> <new>` prints the cut list with exit code 2

#### Scenario: Dry run notes
- **WHEN** `groot rename <name> <new> <file>:<line> --dry-run` leaves files unsearched
- **THEN** the last note is `(search these files as text)`, with the count of files not shown when there are more than 5

#### Scenario: Symbols past the budget
- **WHEN** `groot symbols <name>` leaves projects unloaded
- **THEN** the note is `(searched <n> of <m> projects; use a longer query, or rg for the rest)`

#### Scenario: No repeat advice in a one-shot process
- **WHEN** the tests run
- **THEN** a test renders the notes and refusals and fails when one holds `repeat` or `retry`

### Requirement: Text search
`groot grep <pattern> [path …]` SHALL search the text of files inside groot, with no external search tool.
- **Pattern:** a JavaScript regular expression with the `u` flag, matched per line (`^` and `$` hold per line; no match spans lines). Lines end at `\r\n`, `\r` or `\n`, as the language server counts them; a final line break starts no empty line, and a BOM is not part of line 1 (as ripgrep). The search SHALL run where it can be stopped and SHALL stop after 10 s of search time (reads do not count) with the error `the search for "<pattern>" was stopped after 10 s: …` that names backtracking and `-F`, exit 1; it SHALL never hang. `-F` SHALL take the pattern as a literal string, `-i` SHALL ignore case, `-w` SHALL keep only matches with no letter, digit or `_` right before or after. An invalid pattern (including ripgrep-only syntax such as `(?i)`, `\A`, `\z`) SHALL be one error line `invalid pattern "<pattern>": <reason>; groot grep takes a JavaScript regex (…)`, exit 1.
- **Files:** the files of the tree scan (in a git work tree: tracked and untracked files that git does not ignore; without the provider's ignored folders), TS/JS and all others, inside the scope. The scope SHALL be the working directory, or the given paths: a folder keeps the scanned files under it; a file is searched even when the scan leaves it out. A missing path SHALL be `file not found: <path>`; a folder with no scanned file under it SHALL be an error, not "no hits", and so SHALL a folder outside the workspace. In a git work tree, kept files in a build folder that are no source (ts-provider) SHALL be searched only when a path argument is that folder or inside it; otherwise their hits SHALL be left out with one line `+<n> hits in <m> files under <folders> left out (a folder groot skips): add it as a path`. Files over 8 MB SHALL NOT be read, and binary files (a NUL byte) SHALL NOT be shown; a note SHALL give the count of each and name up to 3 of them. When the walk limit cut the listing, a note SHALL say so.
- **Tests:** files that the provider names test files SHALL be left out unless `--tests`, or named as an argument. When hits were left out, one line SHALL say `+<n> hits in <m> test files left out: add --tests`.
- **Hits:** a hit is a line with a match. The answer SHALL start with `<n> hits in <m> files`, with ` (showing a-b)` when the page is not all of them, or be `no hits`. Files SHALL be in this order: the files of the code provider (TS/JS), then the others after one line `-- other files --` (neutral: some of them have symbols too); inside each part, files outside tests first, then by path. Paths SHALL be relative to the working directory.
- **Structure:** in a TS/JS file, and in a structure-only file (file-structure: CSS, HTML, JSON), hits SHALL be grouped under the smallest symbol that holds the line (in a structure-only file, the smallest entry that holds the match, when several entries share the line), by the rule of "Symbol around a line" on the server's document symbols (on groot's own parse for a structure-only file), with a header `  <kind> <name> (lines <a>-<b>)` (`  <name> (lines <a>-<b>)` for a structure-only file) and ` in <kind> <name> (lines <c>-<d>)` for the next symbol around it, so each header gives the ranges to read; hits outside every symbol SHALL be under `  top level`, and so SHALL hits, in a TS/JS file, in a symbol of one line that has no symbol around it (a one-line top-level statement), so its text is printed once, as the hit line; next groups with the same header are one group. Groups SHALL be in the order of their first hit. A hit line SHALL be `    <line>: <text>`. Hits of other files, and of files without symbols, SHALL be `  <line>: <text>`. A hit SHALL never be shown under a symbol that the server (or groot's parse) did not give.
- **Text:** the source line, trimmed, cut at 100 characters with `…`; when the first match ends past that, the cut SHALL start up to 30 characters before the match, with a leading `…`.
- **Size:** at most `--limit` hits (default 50) from `--offset` (default 0), in display order. When hits are left, the line `+<n> more hits in <m> files → --offset <k>, or narrow with a path` SHALL follow. An offset past the end SHALL say so (exit 0).
- **Bound:** symbols SHALL be asked for at most 100 TS/JS files per call (the one-shot budget of files one step opens), in display order; hits in further files SHALL be shown without symbols, with the note `(symbols for the first 100 TS/JS files only: hits in <n> more files are shown without them)`. Structure-only files SHALL NOT count toward this bound. A file whose symbols groot could not get (the server gave none, or a structure-only file over 2 MB) SHALL be shown without them, with the note `(no symbols for <n> files; their hits are shown without them)`.
- **Long lines:** a TS/JS file or a structure-only file with a line over 50000 characters (minified or bundled) SHALL NOT be sent to the language server or parsed: its hits SHALL be shown without symbols, with the note `(no symbols for <n> files with a line over 50000 characters (minified or bundled): <paths>; their hits are shown without them)`. Such a file SHALL NOT count against the bound above.
- **`--files`:** one line per file, `<path> (<hits>)`, paged by file with `--limit` and `--offset`, with the same header, separator and notes; it SHALL start no language server.
- **Exit:** 0 with an answer, hits or `no hits`; 1 on an error (stdout empty, one stderr line).

#### Scenario: One hit in a one-line function
- **WHEN** `groot grep -F 'p.replace(/' src` runs and the match is on line 11, in the arrow function `clean` inside method `add`
- **THEN** stdout is `1 hit in 1 file`, `src/store.ts`, `  function clean (lines 11-11) in method add (lines 9-13)`, `    11: const clean = …`, and the exit code is 0

#### Scenario: Many hits in one symbol
- **WHEN** `groot grep full src/store.ts` runs and lines 10 and 12 match, both in method `add`
- **THEN** one header `  method add (lines 9-13) in class Store` is printed with both hit lines under it

#### Scenario: Top-level hits
- **WHEN** a file imports the searched name on line 1
- **THEN** that hit is under `  top level`, not under the next symbol

#### Scenario: One-line top-level statement
- **WHEN** `groot grep LIMIT` runs and the only hit is `export const LIMIT = 42;` on line 19
- **THEN** stdout is `1 hit in 1 file`, `a.ts`, `  top level`, `    19: export const LIMIT = 42;`; there is no `const LIMIT (lines 19-19)` header

#### Scenario: Import and one-line constant
- **WHEN** a file has hits on line 1 (an import) and line 3 (a one-line `const`), with no symbol between them
- **THEN** both hits are under one `  top level` header

#### Scenario: A non-code file
- **WHEN** the pattern matches a Markdown file and TS files
- **THEN** the Markdown file comes after `-- other files --`, its hits as `  <line>: <text>`

#### Scenario: Limit
- **WHEN** `groot grep mergePath --limit 2` runs and there are 10 hits
- **THEN** the header says `(showing 1-2)`, the last hit line is followed by `+8 more hits in 5 files → --offset 2, or narrow with a path`, and `--offset 2` shows hits 3-4

#### Scenario: Tests left out
- **WHEN** a test file holds 2 hits and `--tests` is not given
- **THEN** it is not shown, and the line `+2 hits in 1 test file left out: add --tests` is printed

#### Scenario: Files mode
- **WHEN** `groot grep mergePath --files` runs
- **THEN** each file is one line `<path> (<hits>)`, and no outline is asked

#### Scenario: Word and case
- **WHEN** `groot grep -w path src/store.ts` runs
- **THEN** `paths` does not match, `path` and `./router/path` do; and `-i STORE` matches `Store`

#### Scenario: No hits
- **WHEN** nothing matches
- **THEN** stdout is `no hits`, stderr is empty, and the exit code is 0

#### Scenario: A pattern that backtracks without end
- **WHEN** the search runs past its 10 s bound (`(a+)+$` on a long line of `a`)
- **THEN** it is stopped, stderr is one line that starts `the search for "(a+)+$" was stopped after 10 s`, stdout is empty, and the exit code is 1

#### Scenario: Lines as ripgrep counts them
- **WHEN** `^$` or `a*` is searched in files that end with a line break, or `^x` in a file with a BOM
- **THEN** no hit is reported past the last line, and the first line matches `^x`

#### Scenario: A folder groot skips
- **WHEN** git keeps `build/release.ts` with a hit, no project config includes it, and the search has no path
- **THEN** the hit is not shown and the line `+1 hit in 1 file under build left out (a folder groot skips): add it as a path` is printed; `groot grep <pattern> build` shows it

#### Scenario: Invalid pattern
- **WHEN** `groot grep 'p.replace(/'` runs
- **THEN** stderr is one line that starts `invalid pattern "p.replace(/": ` and names the JavaScript flavor, stdout is empty, and the exit code is 1

#### Scenario: Structure bound
- **WHEN** a page holds hits in 103 TS files
- **THEN** 100 files are outlined, the other 3 are shown without symbols, and the note says so

#### Scenario: A CSS file
- **WHEN** the pattern matches a TS file and a rule in `src/app.css`
- **THEN** the CSS file comes after `-- other files --`, its hit under `  .btn (lines <a>-<b>)`

### Requirement: Place of a name
A command that takes a `<name>` SHALL take an optional `<place>` after it: `<file>`, `<file>:<line>` or `<file>:<line>:<col>`. With a column, the position SHALL be that column of that line and no search of the line SHALL happen (position-resolution "Column wins"); the name SHALL still be given, and an error SHALL say so when the column is not inside that name. For `rename` the argument after the new name SHALL always be the place, whatever its text. `def`, `brief`, `refs`, `impl` and `hover` SHALL read a place by its text (see "Several names in def"). A ready command in a list SHALL carry `<file>:<line>`.

#### Scenario: Column from a note
- **WHEN** an answer ends with `(2 more on line: cols 30, 51)` and the agent runs the same command with `:30` added to the place
- **THEN** the answer is for the match at column 30, with no "more on line" note

#### Scenario: A plain file name after a single name
- **WHEN** `groot rename greet hello index.ts --dry-run` runs
- **THEN** `index.ts` is the file of `greet`

#### Scenario: A file of this folder after a name of refs
- **WHEN** `groot refs greet ./index.ts` runs
- **THEN** `./index.ts` is the file of `greet`

### Requirement: Check files
`groot check <file> [<file> …]` SHALL print the diagnostics text of the diagnostics spec for any number of files, with the importers note (diagnostics "Importers note"), for the content on disk at the time of the call. A call starts the language server and loads what the files import. No text of groot SHALL promise a speed. When the type check of a file did not finish within the wait, the file's section SHALL say so (the header `<file> — not finished`, then `(the type check did not finish in <N> s; errors may be missing)`), never `clean`.

#### Scenario: Clean files
- **WHEN** `groot check src/a.ts src/b.ts` runs and both files have no error or warning
- **THEN** stdout is `clean: src/a.ts, src/b.ts`, then the importers note, and the exit code is 0

#### Scenario: Errors only
- **WHEN** `groot check src/a.ts --severity error` runs on a file with one error and two warnings
- **THEN** only the error is listed

#### Scenario: More than 20 files
- **WHEN** `groot check` gets 21 files
- **THEN** all 21 files are checked; there is no usage error

#### Scenario: A shell glob
- **WHEN** `groot check src/*.ts` gets 60 files
- **THEN** all 60 files are checked; there is no usage error

#### Scenario: Check not finished
- **WHEN** no diagnostics for the file's content arrive within the wait
- **THEN** the file's section holds the "did not finish" note and the file is not in the `clean:` line

### Requirement: One wording
Every hint, note and error that groot prints SHALL use the words of the command line:
- A hint to get more SHALL be the flag as the agent types it: `--offset 30`, `--limit 50`, `--depth 2`, `--snippets`, `--dry-run`. This holds for every command, `grep` included (`+<n> more hits in <m> files → --offset <k>, or narrow with a path`).
- A pointer to another capability SHALL be a command: `groot symbols <name>`, `groot hover`, `groot refs`, `groot check`, `groot status`.
- No text SHALL name an MCP tool (`groot_status`, `lsp_…`, `symbol_brief`), a JSON argument (`dryRun`, `offset=`, `limit=`, `depth=`, `snippets=`), or a tool of one client (such as `Read`).
- No text SHALL say `retry`. Where running the same command again helps (a file changed during a rename), the text SHALL say `run the command again`.

#### Scenario: Paging hint
- **WHEN** a references answer is cut
- **THEN** its last line is `+K more → --offset <next>`

#### Scenario: Word scan
- **WHEN** the tests run
- **THEN** a test scans every golden file and every formatter and note source and fails on `lsp_`, `symbol_brief`, `dryRun`, `offset=`, `limit=`, `depth=`, `snippets=` or `retry` in printed text

#### Scenario: No repeat clause
- **WHEN** a symbol search in the shell leaves projects unloaded
- **THEN** the note is `(searched <n> of <m> projects; use a longer query, or rg for the rest)`, with no `repeat the command` clause

### Requirement: Status command
`groot status` SHALL print which language servers groot finds for the workspace root of the call and where each comes from (see server-status "Found language servers" and "One-shot header"). It SHALL take no argument and no flag, SHALL start no language server, and SHALL exit 0. `groot --help` SHALL list it with its own line; the instructions block SHALL NOT.

#### Scenario: Status in a project
- **WHEN** `groot status` runs in a folder with a `node_modules/typescript` of version 7
- **THEN** stdout is the one-shot header, `language servers for <root> (found, not started):`, the `TypeScript` line and one line per engine, and no server process was started

#### Scenario: An argument
- **WHEN** `groot status src` runs
- **THEN** the result is a usage error with exit code 1, and no server process was started

#### Scenario: The one way to see it
- **WHEN** the package is installed
- **THEN** it has no MCP server and no `groot_status` tool; `groot status` is the one way to see the found block

### Requirement: Text search in a folder the scan leaves out
When a folder argument of `groot grep` is inside the root and the tree scan keeps no file under it (a folder under `node_modules` or another folder the provider skips, a gitignored folder), the search SHALL walk that folder on its own: every file under it, with no folder skipped below it but `.git` (a package ships its code in `dist`), up to the walk limit, with the same file size, binary, test and structure rules. Only a folder with no file at all under it SHALL keep the error `no file to search under <folder>`.

#### Scenario: A package under node_modules
- **WHEN** `groot grep createConnection node_modules/vscode-languageserver/lib` runs
- **THEN** the hits in that folder are printed with exit code 0

#### Scenario: Search without a path
- **WHEN** `groot grep createConnection` runs in the same root
- **THEN** no file under `node_modules` is searched, as before

### Requirement: Logs
Logs SHALL be off unless `GROOT_LOG` is set. With `GROOT_LOG` set, the logger SHALL write to stderr only, each line starting with `[groot] <level>: `, and SHALL honor the values `error`, `info` and `debug`; an unknown value SHALL mean `info`.

#### Scenario: No variable
- **WHEN** `groot refs greet` runs and `GROOT_LOG` is unset
- **THEN** stderr holds no log line

#### Scenario: Debug
- **WHEN** `GROOT_LOG=debug groot refs greet` runs
- **THEN** stderr holds lines that start with `[groot] debug: `, and stdout holds only the answer

#### Scenario: Unknown value
- **WHEN** `GROOT_LOG` has an unknown value
- **THEN** `info` and `error` lines are written and `debug` lines are not

### Requirement: Console output stays off stdout
stdout SHALL carry only the answer. Every `console` method that prints to stdout (`log`, `info`, `debug`, `dir`, `table`, `group`, `count`, `time` and the like) SHALL be sent to stderr before any command runs, so a stray call in groot or in a library never mixes into the answer.

#### Scenario: Stray console call
- **WHEN** code calls `console.log`, `console.info` or `console.debug` during a command
- **THEN** the text goes to stderr and stdout holds only the answer

### Requirement: Exit after the answer
After the answer is written, the command SHALL stop every language server and extra server it started, within 3 s in total, and SHALL then exit with the exit code of the answer. No child process SHALL be left.

#### Scenario: Servers stopped
- **WHEN** `groot refs greet` ran and started a TypeScript server
- **THEN** the server process has exited when `groot` exits, and the exit code is 0

#### Scenario: A server that does not stop
- **WHEN** a language server does not answer `shutdown`
- **THEN** `groot` still exits within about 3 s after the answer, and the server process is killed

### Requirement: Languages
groot SHALL serve TypeScript and JavaScript, and read the structure of CSS, HTML and JSON files (`outline`, `at`, `grep`). A new language SHALL be added only if its language server answers a cold call (a fresh process per command) in about 1-2 s; a slower server needs a daemon decision first.

#### Scenario: Slow server
- **WHEN** a language server needs more than about 2 s to answer a cold call
- **THEN** groot does not add that language until a daemon is decided

### Requirement: Worktree copies in name lookup
A name lookup SHALL use the workspace symbol search with the main checkout's copies left out (see workspace-symbol "Main checkout copies in a git worktree"), so one symbol seen through both checkouts is one match. When the name resolves to a file inside the root whose copy in the main checkout was left out (its twin):
- `refs` and `brief` SHALL ask for the references at the worktree's declaration and at the twin, keep the twin's answers that are inside the root, merge both and remove duplicates. A use outside the root found through the twin (a file of the main checkout) SHALL not be listed. No note.
- `rename` SHALL write nothing and exit 1 with the error `not renamed: imports in this worktree resolve to the main checkout's copy, <path>, so a rename here would miss uses; install dependencies in this worktree so the package resolves here, then rename again`, with `<path>` printed as every path outside the root. This holds with `--dry-run` too. A rename of a symbol with no twin SHALL work as before, in a worktree too.
- The same SHALL hold when the agent gives a place (`<file>:<line>`) in a linked worktree: `refs`, `brief` and `rename` SHALL then run the name search too, to find the twin. In a checkout that is not a linked worktree, no search SHALL be added.
- `def`, `hover` and `impl` SHALL answer as usual.

#### Scenario: Definition from a worktree
- **WHEN** a worktree at `<main>/.claude/worktrees/x` has no own install, the main checkout links the workspace package `@acme/domain`, and `groot def homeTitle` runs in the worktree
- **THEN** the answer is the definition in `packages/domain/src/home.ts`, with no list, and the exit code is 0, on tsgo and on typescript-language-server

#### Scenario: References from a worktree
- **WHEN** `groot refs homeTitle` runs in that worktree, and the main checkout's own app uses `homeTitle` too
- **THEN** the uses in the worktree's app are listed, no file of the main checkout is listed, there is no note, and the exit code is 0, on tsgo and on typescript-language-server

#### Scenario: Rename from a worktree
- **WHEN** `groot rename homeTitle titleOf` runs in that worktree
- **THEN** no file changes, stderr is the `not renamed:` line, and the exit code is 1

#### Scenario: A place in a worktree
- **WHEN** `groot rename homeTitle titleOf packages/domain/src/home.ts:5 --dry-run` runs in that worktree
- **THEN** no file changes, stderr is the `not renamed:` line, and the exit code is 1; `groot refs homeTitle packages/domain/src/home.ts:5` lists the worktree app's uses

#### Scenario: Rename without a twin in a worktree
- **WHEN** `groot rename page render` runs in that worktree (`page` has no copy loaded from the main checkout)
- **THEN** the rename is done as in a plain checkout and the exit code is 0

#### Scenario: Worktree with its own install
- **WHEN** the worktree links the package in its own `node_modules` and `groot refs homeTitle` runs
- **THEN** the uses in the worktree's app are listed, and `groot rename homeTitle titleOf` renames as in a plain checkout

### Requirement: Declaration first
When the exact matches of a name (after "Worktree copies in name lookup", one per name and file, from a search that was not cut) are exactly one top-level declaration of tier 1 (exported, outside test files; see "Ranking and list") and one or more members, and no other match, `def` (also with `--type`), `refs`, `brief` and `hover` SHALL answer for the top-level declaration, as for one match, with exit code 0. A member is a match of kind method, property, field or enum member; a top-level declaration is a match that is not a member and has no container (see workspace-symbol "Member and top-level data"). The same rule SHALL hold for the declarations of a name in one given file. After the answer, one last line SHALL name the members by rank (see "Ranking and list"), at most 3, each as `<name as found> → <ready command>` with the user's flags kept, joined by `; `: `also members: <m1> → <cmd1>; <m2> → <cmd2>; <m3> → <cmd3>`, then `; +<n> more → groot symbols <name>` when more exist. With one member the line starts `also a member: `. `rename` and `impl` SHALL keep the list.

#### Scenario: Function and properties
- **WHEN** `hiddenIds` is a top-level function in `src/a.ts`, and a property of the interfaces `Filters` (line 2) and `Prefs` (line 5) in `src/b.ts`, and `groot def hiddenIds` runs
- **THEN** the answer is the function's definition with its body, the last line is `also members: Filters.hiddenIds → groot def hiddenIds src/b.ts:2; Prefs.hiddenIds → groot def hiddenIds src/b.ts:5`, and the exit code is 0

#### Scenario: Flags kept in the note
- **WHEN** `groot refs hiddenIds --no-snippets` runs on the same files
- **THEN** the references of the function are printed and the note's commands end with `--no-snippets`

#### Scenario: More than three members
- **WHEN** the function has 5 same-named members and `groot def hiddenIds` runs
- **THEN** the note shows 3 members, then `+2 more → groot symbols hiddenIds`

#### Scenario: Two top-level declarations
- **WHEN** `hiddenIds` is a top-level function in two files and a property in a third, and `groot def hiddenIds` runs
- **THEN** the list of 3 matches is printed and the exit code is 2

#### Scenario: A local in a test is not the declaration
- **WHEN** the matches are a `const exists` inside a `test(…)` callback (no container, tier 3) and two interface properties
- **THEN** the list is printed and the exit code is 2

#### Scenario: A namespace function is not a member
- **WHEN** the matches are a top-level function and a function inside a namespace
- **THEN** the list is printed and the exit code is 2

#### Scenario: Rename keeps the list
- **WHEN** `groot rename hiddenIds hiddenKeys` runs on the function and the properties
- **THEN** nothing is written, the list is printed and the exit code is 2

### Requirement: Answers for flags of other tools
Flags that agents bring from other tools SHALL get the groot answer, instead of `unknown flag "<flag>"; run groot --help`:
- `--include`, `--exclude`, `--exclude-dir`, `-g`, `--glob` (with or without `=<value>`) SHALL be an error (exit 1, nothing runs): `groot grep has no <flag>: tests are left out unless --tests, and a path narrows the search: groot grep <pattern> <path>`.
- `--no-tests` given to `grep`, and `--body` given to `def`, ask for what groot does by default. They SHALL be accepted with no error and no note, and the answer SHALL be the one without them. Given together with their opposite (`--tests`, `--no-body`), they SHALL be the error `--<a> and --<b> cannot be used together`.
Any other unknown flag SHALL keep the current error.

#### Scenario: Include glob
- **WHEN** `groot grep foo --include=*.ts` runs
- **THEN** stderr is `groot: groot grep has no --include: tests are left out unless --tests, and a path narrows the search: groot grep <pattern> <path>` and the exit code is 1

#### Scenario: Exclude tests
- **WHEN** `groot grep foo src -g '!*.test.*'` runs
- **THEN** stderr names `-g` and the groot way, and the exit code is 1

#### Scenario: No tests
- **WHEN** `groot grep foo --no-tests` runs
- **THEN** the answer is that of `groot grep foo`, stderr is empty, and the exit code is that of `groot grep foo`

#### Scenario: Body for def
- **WHEN** `groot def compose --body` runs
- **THEN** the answer is that of `groot def compose` and stderr is empty

#### Scenario: Other unknown flag
- **WHEN** `groot grep foo --colour` runs
- **THEN** stderr is `groot: unknown flag "--colour"; run groot --help`

### Requirement: Alternation hint in grep
When `groot grep` runs a regex pattern (no `-F`) that holds `\|` and finds no hits, the answer SHALL be `no hits`, then one line: `(in groot grep | is the alternation and \| is a literal |; try: groot grep '<pattern>' …)`, where the suggested command is the same command with every `\|` in the pattern replaced by `|` (paths and flags kept). The pattern SHALL not be rewritten: with hits, or with `-F`, nothing changes. The exit code stays 0.

#### Scenario: Basic-grep alternation
- **WHEN** `groot grep 'createStore\|useStore' src` runs and no line holds the literal text
- **THEN** stdout is `no hits` and the hint line with `groot grep 'createStore|useStore' src`, and the exit code is 0

#### Scenario: Literal bar with hits
- **WHEN** `groot grep 'a \|\| b' src` runs and a line holds `a || b`
- **THEN** the hit is printed and there is no hint

### Requirement: Outline of several files
`groot outline` SHALL take one or more file paths (a shell glob gives them). A path that is a folder SHALL be an error line for that path, `<folder> is a folder; pass its files, e.g. groot outline <folder>/*.ts`, with the other paths still answered. A test file SHALL be outlined like any file. Each file SHALL get its own section in the form of outline "Output shape", sections in the order given and separated by one empty line. With more than one file and no `--depth`, the depth SHALL be 1. The sum of entry lines of all sections SHALL be at most 300: the first file is always shown (with its own line cap), and when the next file does not fit whole, the answer SHALL end with `+<K> more files not shown, from <file>; outline them in another call`, where K is the count of files not shown and `<file>` the first of them. Files after the budget SHALL NOT be sent to the language server.

#### Scenario: Shell expansion
- **WHEN** `groot outline src/a.ts src/b.ts` runs
- **THEN** two sections are printed, each at depth 1, separated by an empty line, and the exit code is 0

#### Scenario: A folder
- **WHEN** `groot outline src src/a.ts` runs
- **THEN** stdout holds the section of `src/a.ts`, stderr holds `groot: src is a folder; pass its files, e.g. groot outline src/*.ts`, and the exit code is 1

#### Scenario: Over the budget
- **WHEN** 40 files are outlined and the first 25 files fill 290 entry lines, the 26th more than 10
- **THEN** 25 sections are printed and the last line is `+15 more files not shown, from <26th file>; outline them in another call`

#### Scenario: A bad path among good ones
- **WHEN** `groot outline src/nope.ts src/a.ts` runs
- **THEN** stdout holds the section of `src/a.ts`, stderr holds `groot: file not found: src/nope.ts`, and the exit code is 1

### Requirement: Hover by name says where
`groot hover <name>` without a place SHALL print, before the hover text, one line `<name> → <file>:<line>` with the place it resolved the name to (the file from the working directory), as `def --no-body` names a place. With a place given, the hover text SHALL be printed alone.

#### Scenario: Hover by name
- **WHEN** `groot hover Store` runs and `class Store` is declared on line 6 of `src/store.ts`
- **THEN** stdout is `Store → src/store.ts:6`, then `class Store`

### Requirement: Several names in brief
`groot brief` SHALL read its arguments as `def` does ("Several names in def"): each argument is a name unless it is a place by its text, and a place belongs to the name before it. Each name SHALL get its own answer, in the order asked, joined as `def` joins its answers, with one language server start for all. A name that fails SHALL print its error and the other names SHALL still be answered; the exit code SHALL follow the rule of `def` with several names. `--body` SHALL apply to every name.

#### Scenario: Two names
- **WHEN** `groot brief useToggleFocus useCompleteUndo` runs and each name has one symbol
- **THEN** two brief answers are printed, in that order, and the exit code is 0

#### Scenario: One name is unknown
- **WHEN** `groot brief known unknownName` runs
- **THEN** the answer of `known` is printed, the error of `unknownName` is printed as `def` prints it, and the exit code is the one `def` gives in that case

### Requirement: One name for the one-target commands
When `rename` gets, after the new name, an argument that is not a place by its text and that names no file, the command SHALL fail with exit code 1 and one line that says the command takes one name and to run it once per name. It SHALL NOT say `file not found`. `refs`, `impl` and `hover` are not one-target commands: they take several names (see "Several names in refs, impl and hover").

#### Scenario: Two names for rename
- **WHEN** `groot rename collect gather twice --dry-run` runs and no file `twice` exists
- **THEN** stderr is one line that names `rename`, says it takes one name, and names `twice`; the exit code is 1

#### Scenario: Two names for refs
- **WHEN** `groot refs RowInput ItemRowProps` runs and no file `ItemRowProps` exists
- **THEN** there is no one-name error: both names are answered (see "Several names in refs, impl and hover")

#### Scenario: A bare file name is still a place
- **WHEN** `groot rename load save a.ts --dry-run` runs in a folder that has `a.ts`
- **THEN** `a.ts` is the file of `load`, as before

### Requirement: Several names in refs, impl and hover
`groot refs`, `groot impl` and `groot hover` SHALL read their arguments as `def` does ("Several names in def"): a place by its text belongs to the name before it; every other argument is a name. Each name SHALL get the answer that the same command with that one name gives, in order, joined as `def` joins answers, with one language server start. A failed name SHALL not stop the others; the exit code SHALL follow `def` with several names. Every flag SHALL apply to every name, except `--offset`.

#### Scenario: Two names for refs
- **WHEN** `groot refs FrameCounter hasFrameFlag` runs and each name has one symbol
- **THEN** stdout is the answer of `groot refs FrameCounter`, an empty line, and the answer of `groot refs hasFrameFlag`; the exit code is 0

#### Scenario: Two names for hover
- **WHEN** `groot hover Store count src/a.ts:12` runs
- **THEN** stdout is the answer of `groot hover Store` (with its `Store → <file>:<line>` line), an empty line, and the hover text of `count` at `src/a.ts:12` alone

#### Scenario: Two names for impl
- **WHEN** `groot impl Shape Router` runs and each name has implementations
- **THEN** stdout is the answer of `groot impl Shape`, an empty line, and the answer of `groot impl Router`

#### Scenario: A bare file name is a name
- **WHEN** `groot refs load a.ts` runs, `a.ts` exists and no symbol is named `a.ts`
- **THEN** stdout is the answer for `load`, stderr is the `no symbol named "a.ts"` line that ends with `; for the file, write ./a.ts`, and the exit code is 1

#### Scenario: An unknown name among others
- **WHEN** `groot refs noSuchName collect` runs
- **THEN** stdout is the answer for `collect`, stderr is the `no symbol named "noSuchName"` line, and the exit code is 1

#### Scenario: Offset with several names
- **WHEN** `groot refs collect Store --offset 5` or `groot impl Shape Router --offset 5` runs
- **THEN** the result is a usage error that names the command used, and no name is looked up

### Requirement: Same name twice in one file
Declarations with the same name in one file SHALL count as one match only when the language server says that they are one symbol (they share their uses), or two halves with one definition, such as a type and a value. Members never are halves. `def` and `rename` SHALL cover both halves from one place; `refs`, `brief`, `hover` and `impl` SHALL answer for each half, in the order of the file, with its place. Any other two declarations are two matches, and "Never guess" applies.

#### Scenario: Two local functions
- **WHEN** a test file has a function `setup` in each of two `describe` callbacks, and `groot rename setup init` runs
- **THEN** nothing is written, both ready commands are listed, each with its line, and the exit code is 2; `def` and `refs` list them too

#### Scenario: Overloads
- **WHEN** `groot refs <name>` runs for a function with two overload signatures, an interface declared twice in a file, a function with a namespace, or a getter with its setter
- **THEN** the references are printed with exit code 0

#### Scenario: Type and constant
- **WHEN** a file has `interface Dual` and `const Dual`
- **THEN** `groot def Dual` prints both, and `groot rename Dual Duo` renames both with all uses

#### Scenario: References of a type and a value
- **WHEN** a file has `export const User = z.object({ ... })` and `export type User = z.infer<typeof User>`, both used in another file, and `groot refs User` runs
- **THEN** the exit code is 0, and stdout has `User → <path>:<line>:<column>` of the constant with its uses, an empty line, and the same for the type; no list is printed

#### Scenario: Place of each half
- **WHEN** `refs`, `hover` or `impl` answers for a type and a value
- **THEN** `<name> → <path>:<line>:<column>` stands before each answer; `brief` has the place in its own header

#### Scenario: Same answer for both halves
- **WHEN** the answers for the two halves are the same
- **THEN** the answer is printed once, with both places

#### Scenario: A pair in a list
- **WHEN** a type and a value `Twice` are in `src/twice.ts`, another `Twice` is in `src/other.ts`, and `groot refs Twice` runs
- **THEN** the ready command for the pair is `groot refs Twice src/twice.ts`, with no line, so that it answers for both

#### Scenario: CommonJS export
- **WHEN** a file has `function save() {}` and `module.exports.save = save`, in any order, and `groot def save` or `groot refs save` runs
- **THEN** the exit code is 0 and no list is printed

#### Scenario: One half without uses
- **WHEN** only the type of such a pair is used, and `groot refs User` runs
- **THEN** both answers are printed, and the one of the constant says `no references found for User at <line>:<column>`

#### Scenario: Static and instance member
- **WHEN** a class has a static and an instance method `make`, and `groot refs make` runs
- **THEN** two ready commands are listed, and the exit code is 2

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

### Requirement: Name lookup while the server is loading
When the language server was still loading during a name lookup, the lookup SHALL count as cut: a match is listed with the cut header (exit 2) and no command runs from it. This SHALL hold also with a file argument: the matches in that file are listed. With no match the error SHALL be `no symbol named "<name>" yet: the language server was still loading after <s> s; try: groot grep <name>`.

#### Scenario: Server still loading
- **WHEN** the server is not ready after the wait and has no match for `foo`
- **THEN** `groot def foo` prints the error with the time, and the exit code is 1

#### Scenario: One match while loading
- **WHEN** the server is not ready after the wait and returns one match for `foo`
- **THEN** `groot rename foo bar` writes nothing and lists the match, and the exit code is 2

### Requirement: Name in files that were not searched
When files that a name lookup did not search may hold the name, `def`, `hover`, a list of matches and the "no symbol" error SHALL say so with the notes of read-tools "Texts of the notes": for unread files, and for unknown files in a build folder that hold the name.

#### Scenario: Script in a build folder
- **WHEN** `build/gen.js` is tracked, no project config includes it, it declares `onlyScript`, and `groot def onlyScript` runs
- **THEN** stderr says that 1 file under `build` names it and gives `groot grep onlyScript build`, and the exit code is 1

#### Scenario: Same name in source and in an unknown build file
- **WHEN** `both` is declared in `src/base.ts` and in `build/gen.js`, and `groot def both` runs
- **THEN** the definition in `src/base.ts` is printed, followed by the note about `build`

### Requirement: Workspace root
The workspace root SHALL be the nearest folder with `.git`, from the working directory up. Without one it SHALL be the nearest folder with `pnpm-workspace.yaml` or a `package.json` with `workspaces`, below the home folder, whose patterns match the package that the working directory is in (or when no package.json lies between them). Without one it SHALL be the working directory.

#### Scenario: Git first
- **WHEN** a package of a workspace is a git repository of its own
- **THEN** the root is that package, as before

#### Scenario: Package of a workspace without git
- **WHEN** there is no git, the root `package.json` has `workspaces`, `packages/b` uses `shared` of `packages/a`, and `groot refs shared` runs in `packages/a`
- **THEN** the use in `packages/b` is listed, with no note

#### Scenario: Workspace that leaves the package out
- **WHEN** there is no git, a folder far above has `workspaces: ["packages/*"]`, and `groot refs shared` runs in `old/mine`, which has a `package.json`
- **THEN** the root is `old/mine`, with no note

### Requirement: Note for a root that is a part of a project
When the root is only the working directory and a folder above it, below the home folder, holds a `package.json`, `tsconfig.json` or `jsconfig.json` (not a workspace that leaves the package out), the answers of `refs`, `brief`, `impl`, `rename` and `mv` and the "no symbol" error SHALL end with `(no git or workspace root: only this folder was searched; run it in <folder> to search the whole project)`.

#### Scenario: Folder of a project without git
- **WHEN** there is no git and no workspace, and `groot refs shared` runs in `src` of a folder with a `package.json`
- **THEN** the answer ends with the note, which names that folder as `..`

#### Scenario: Stray package.json in the home folder
- **WHEN** the only `package.json` above is in the home folder
- **THEN** the root is the working directory, and there is no note

### Requirement: Files that grep cannot read
`groot grep` SHALL name files and folders in its scope that exist but cannot be read: `(could not read <paths>)`, at most 3 paths and `+N more`. A file given by name that cannot be read SHALL be an error. A UTF-16 file with a byte order mark SHALL be searched as text.

#### Scenario: No read permission
- **WHEN** one file in the scope has no read permission
- **THEN** the hits of the other files are printed, followed by the note with that file, also after `no hits`

#### Scenario: UTF-16 file
- **WHEN** a UTF-16 file with a byte order mark holds `widget` on line 1
- **THEN** `groot grep widget` lists that line

### Requirement: Closest names
When a complete search finds no symbol with the name, the error SHALL name at most 3 closest names in place of the `groot symbols` hint: `no symbol named "<name>"; closest: <a>, <b>`. A closest name SHALL be a symbol of the workspace that differs by letter case, or by at most 2 letters added, left out, changed or exchanged (1 for a name of less than 6 letters; none for less than 4), the nearest first. With none, the text stays `try: groot symbols <name>`. No command SHALL run with a closest name, and a command that finds its symbol SHALL NOT look for one.

#### Scenario: One letter left out
- **WHEN** `groot def creatMainScene` runs and `createMainScene` is a symbol
- **THEN** stderr is `groot: no symbol named "creatMainScene"; closest: createMainScene`, and the exit code is 1

#### Scenario: Nothing close
- **WHEN** `groot def noSuchName` runs and no symbol is close to it
- **THEN** stderr is `groot: no symbol named "noSuchName"; try: groot symbols noSuchName`

### Requirement: A path in another project
When a path given to `rename`, `mv` or `grep` lies outside the workspace root, the error SHALL give the command that works: `<path> is outside this workspace (<root>); run it there: cd <folder> && groot <command>`, with the root of the other project as the folder and the paths relative to it. When `mv` names one path in the workspace and one outside it, or paths in two projects, the error SHALL say that it moves inside one project only. Nothing SHALL be written.

#### Scenario: Rename in another project
- **WHEN** `groot rename a b /work/other/src/x.ts:3` runs in `/work/mine`
- **THEN** stderr ends with `run it there: cd /work/other && groot rename a b src/x.ts:3`, and the exit code is 1
