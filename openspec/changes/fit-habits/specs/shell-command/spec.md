## ADDED Requirements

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
- `groot outline <file> [<file> …] [--depth N | --exports]`: the symbols of files (see "Outline of several files"); `--exports`: only what each file exports (see outline "Exports view").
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
- **WHEN** `groot outline src/a.ts --exports --depth 2` runs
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

#### Scenario: A large JSON array
- **WHEN** `groot at files.json:150` runs and line 150 is a string inside the array `files` on lines 20-322
- **THEN** the answer is line 20, `  … lines 21-129`, lines 130 to 170 with their numbers, and `  … lines 171-322; another place: groot at files.json:<line>`

#### Scenario: A line in a test
- **WHEN** `groot at src/cart.test.ts:8` runs and line 8 is inside `it("adds an item", () => {…})` on lines 7-9 inside `describe("cart", …)` on lines 3-46
- **THEN** the header is `src/cart.test.ts:8 → it("adds an item") (lines 7-9) in describe("cart") (lines 3-46)`, followed by the three lines

### Requirement: Text search
`groot grep <pattern> [path …]` SHALL search the text of files inside groot, with no external search tool.
- **Pattern:** a JavaScript regular expression with the `u` flag, matched per line (`^` and `$` hold per line; no match spans lines). Lines end at `\r\n`, `\r` or `\n`, as the language server counts them; a final line break starts no empty line, and a BOM is not part of line 1 (as ripgrep). The search SHALL run where it can be stopped and SHALL stop after 10 s of search time (reads do not count) with the error `the search for "<pattern>" was stopped after 10 s: …` that names backtracking and `-F`, exit 1; it SHALL never hang. `-F` SHALL take the pattern as a literal string, `-i` SHALL ignore case, `-w` SHALL keep only matches with no letter, digit or `_` right before or after. An invalid pattern (including ripgrep-only syntax such as `(?i)`, `\A`, `\z`) SHALL be one error line `invalid pattern "<pattern>": <reason>; groot grep takes a JavaScript regex (…)`, exit 1.
- **Files:** the files of the tree scan (in a git work tree: tracked and untracked files that git does not ignore; without the provider's ignored folders), TS/JS and all others, inside the scope. The scope SHALL be the working directory, or the given paths: a folder keeps the scanned files under it; a file is searched even when the scan leaves it out. A missing path SHALL be `file not found: <path>`; a folder with no scanned file under it SHALL be an error, not "no hits", and so SHALL a folder outside the workspace. In a git work tree, files that git keeps under a folder the provider skips (`dist`, `build`…) SHALL be searched only when a path argument is that folder or inside it; otherwise their hits SHALL be left out with one line `+<n> hits in <m> files under <folders> left out (a folder groot skips): add it as a path`. Files over 8 MB SHALL NOT be read, and binary files (a NUL byte) SHALL NOT be shown; a note SHALL give the count of each and name up to 3 of them. When the walk limit cut the listing, a note SHALL say so.
- **Tests:** files that the provider names test files SHALL be left out unless `--tests`, or named as an argument. When hits were left out, one line SHALL say `+<n> hits in <m> test files left out: add --tests`.
- **Hits:** a hit is a line with a match. The answer SHALL start with `<n> hits in <m> files`, with ` (showing a-b)` when the page is not all of them, or be `no hits`. Files SHALL be in this order: the files of the code provider (TS/JS), then the others after one line `-- other files --` (neutral: some of them have symbols too); inside each part, files outside tests first, then by path. Paths SHALL be relative to the working directory.
- **Structure:** in a TS/JS file, and in a structure-only file (file-structure: CSS, HTML, JSON), hits SHALL be grouped under the smallest symbol that holds the line (in a structure-only file, the smallest entry that holds the match, when several entries share the line), by the rule of "Symbol around a line" on the server's document symbols (on groot's own parse for a structure-only file), with a header `  <kind> <name> (lines <a>-<b>)` (`  <name> (lines <a>-<b>)` for a structure-only file) and ` in <kind> <name> (lines <c>-<d>)` for the next symbol around it, so each header gives the ranges to read; hits outside every symbol SHALL be under `  top level`. Groups SHALL be in the order of their first hit. A hit line SHALL be `    <line>: <text>`. Hits of other files, and of files without symbols, SHALL be `  <line>: <text>`. A hit SHALL never be shown under a symbol that the server (or groot's parse) did not give.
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
- **WHEN** git keeps `build/release.ts` with a hit and the search has no path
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
