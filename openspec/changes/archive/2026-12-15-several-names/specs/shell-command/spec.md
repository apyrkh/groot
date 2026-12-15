## MODIFIED Requirements

### Requirement: Commands
The package SHALL ship one bin, `groot`. Its commands are the one API of groot. `<place>` is `<file>`, `<file>:<line>` or `<file>:<line>:<col>` (see "Place of a name"). The commands SHALL be:
- `groot def <name> [<place>] [<name> [<place>] …] [--no-body] [--type] [--offset N]`: the definition of each name, with its source unless `--no-body` (see "Several names in def"). `--type` gives the definition of the type of the value. `--offset` pages the targets of one name and SHALL be a usage error with several names.
- `groot impl <name> [<place>] [<name> [<place>] …] [--offset N]`: the implementations of each interface or method (see "Several names in refs, impl and hover").
- `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the symbol around each line (see "Symbol around a line").
- `groot refs <name> [<place>] [<name> [<place>] …] [--offset N] [--limit N] [--snippets | --no-snippets] [--declaration]`: every use of each name (see "Several names in refs, impl and hover").
- `groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]`: a text search; hits in TS/JS files are shown under their enclosing symbol (see "Text search").
- `groot hover <name> [<place>] [<name> [<place>] …]`: the type and the docs of each name (see "Several names in refs, impl and hover").
- `groot brief <name> [<place>] [<name> [<place>] …] [--body]`: what each symbol is and who uses it (see symbol-brief and "Several names in brief").
- `groot outline <file> [<file> …] [--depth N | --exports]`: the symbols of files (see "Outline of several files"); `--exports`: only what each file exports (see outline "Exports view").
- `groot symbols <query> [--limit N]`: symbols by a part of the name.
- `groot check <file> [<file> …] [--severity error|warning|all]`: the errors and warnings of 1 to 20 files (see "Check files").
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

## ADDED Requirements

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
