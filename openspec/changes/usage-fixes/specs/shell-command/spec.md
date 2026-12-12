## MODIFIED Requirements

### Requirement: Commands
The package SHALL ship one bin, `groot`. Its commands are the one API of groot. `<place>` is `<file>`, `<file>:<line>` or `<file>:<line>:<col>` (see "Place of a name"). The commands SHALL be:
- `groot def <name> [<place>] [<name> [<place>] …] [--no-body] [--type] [--offset N]`: the definition of each name, with its source unless `--no-body` (see "Several names in def"). `--type` gives the definition of the type of the value. `--offset` pages the targets of one name and SHALL be a usage error with several names.
- `groot impl <name> [<place>] [--offset N]`: the implementations of an interface or a method.
- `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the symbol around each line (see "Symbol around a line").
- `groot refs <name> [<place>] [--offset N] [--limit N] [--snippets | --no-snippets] [--declaration]`: every use.
- `groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]`: a text search; hits in TS/JS files are shown under their enclosing symbol (see "Text search").
- `groot hover <name> [<place>]`: the type and the docs of a name.
- `groot brief <name> [<place>] [<name> [<place>] …] [--body]`: what each symbol is and who uses it (see symbol-brief and "Several names in brief").
- `groot outline <file> [<file> …] [--depth N | --exports]`: the symbols of files (see "Outline of several files"); `--exports`: only what each file exports (see outline "Exports view").
- `groot symbols <query> [--limit N]`: symbols by a part of the name.
- `groot check <file> [<file> …] [--severity error|warning|all]`: the errors and warnings of 1 to 20 files (see "Check files").
- `groot rename <old> <new> [<place>] [--dry-run]`: rename a symbol in every file.
- `groot mv <from> <to> [--dry-run]`: move a file and update every import, with the checks and refusals of file-move.
- `groot status`: the language servers groot finds (see "Status command").
- `groot instructions`: prints the instructions block (see "Shell instructions block").
- `groot --help` or `-h`: the help text, at most 45 lines, one example per command, the argument rule of `def`, the pattern flavor of `grep`, and one line that says the output is already capped (a cut line says how to read the rest, so `| head` is not needed) and that several groot commands can share one shell line with `;`. `groot --version`: the package version.

Each command SHALL print the text of the core operation it runs (read-tools, symbol-brief, outline, workspace-symbol, diagnostics, rename, file-move), unless this spec says otherwise. `refs`, `impl`, `hover`, `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. `outline` MAY return data for the front-end (the file's lines and every symbol, the locals of functions kept) that it does not print.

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

#### Scenario: Brief of one name
- **WHEN** `groot brief mergePath` runs and one symbol has that name
- **THEN** the answer is the header, the signature, the doc line and the refs and callers line of symbol-brief

## ADDED Requirements

### Requirement: Several names in brief
`groot brief` SHALL read its arguments as `def` does ("Several names in def"): each argument is a name unless it is a place by its text, and a place belongs to the name before it. Each name SHALL get its own answer, in the order asked, joined as `def` joins its answers, with one language server start for all. A name that fails SHALL print its error and the other names SHALL still be answered; the exit code SHALL follow the rule of `def` with several names. `--body` SHALL apply to every name.

#### Scenario: Two names
- **WHEN** `groot brief useToggleFocus useCompleteUndo` runs and each name has one symbol
- **THEN** two brief answers are printed, in that order, and the exit code is 0

#### Scenario: One name is unknown
- **WHEN** `groot brief known unknownName` runs
- **THEN** the answer of `known` is printed, the error of `unknownName` is printed as `def` prints it, and the exit code is the one `def` gives in that case

### Requirement: One name for the one-target commands
When `refs`, `impl`, `hover` or `rename` gets, after its name (for `rename`: after the new name), an argument that is not a place by its text and that names no file, the command SHALL fail with exit code 1 and one line that says the command takes one name and to run it once per name. It SHALL NOT say `file not found`.

#### Scenario: Two names for refs
- **WHEN** `groot refs RowInput ItemRowProps` runs and no file `ItemRowProps` exists
- **THEN** stderr is one line that names `refs`, says it takes one name, and names `ItemRowProps`; the exit code is 1

#### Scenario: A bare file name is still a place
- **WHEN** `groot refs load a.ts` runs in a folder that has `a.ts`
- **THEN** the references of `load` in `a.ts` are answered as before
