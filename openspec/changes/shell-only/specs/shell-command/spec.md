## ADDED Requirements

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
- `groot outline <file> [--depth N]`: the symbols of a file.
- `groot symbols <query> [--limit N]`: symbols by a part of the name.
- `groot check <file> [<file> …] [--severity error|warning|all]`: the errors and warnings of 1 to 20 files (see "Check files").
- `groot rename <old> <new> [<place>] [--dry-run]`: rename a symbol in every file.
- `groot mv <from> <to> [--dry-run]`: move a file and update every import, with the checks and refusals of file-move.
- `groot status`: the language servers groot finds (see "Status command").
- `groot instructions`: prints the instructions block (see "Shell instructions block").
- `groot --help` or `-h`: the help text, at most 45 lines, one example per command, the argument rule of `def`, and the pattern flavor of `grep`. `groot --version`: the package version.

Each command SHALL print the text of the core operation it runs (read-tools, symbol-brief, outline, workspace-symbol, diagnostics, rename, file-move), unless this spec says otherwise. `refs`, `impl`, `hover`, `brief`, `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. `outline` MAY return data for the front-end (the file's lines and every symbol, the locals of functions kept) that it does not print.

#### Scenario: Help
- **WHEN** `groot --help` runs
- **THEN** it prints at most 45 lines with one example line for each of `def`, `impl`, `at`, `grep`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv`, `instructions`, and exits 0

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
Every argument that starts with `-` and is longer than one character SHALL be read as a flag, except after `--`: every later argument SHALL be positional (a `grep` pattern may start with `-`). Known flags: `-h`, `--help`, `--version`, `--no-body`, `--body`, `--type`, `--dry-run`, `--snippets`, `--no-snippets`, `--declaration`, `--depth N`, `--limit N`, `--offset N`, `--severity <error|warning|all>`, and for `grep` only `-F`/`--fixed`, `-i`/`--ignore-case`, `-w`/`--word`, `-n`/`--line-number` (accepted, no effect: lines are always numbered), `--tests`, `--files` (a value also as `--flag=value`). A short flag of `grep` given to another command SHALL be `unknown flag "<flag>"`, as typed. `--offset` takes an integer of 0 or more (0 is the first page, as no offset); the other integer flags take a positive one. A value outside the range a command allows (`--depth`, `--limit`) SHALL be an error that names the flag as typed and the range, for example `--depth: must be from 1 to 6`. A flag that the command does not take, an unknown flag, a missing or invalid value, or `--snippets` together with `--no-snippets` SHALL be an error (exit 1), so a typo never turns a dry run into a write.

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
The package SHALL be `@apyrkh/groot`. A global install (`npm i -g @apyrkh/groot` or `bun add -g @apyrkh/groot`) SHALL put `groot` on PATH, and no other command. `npx -y @apyrkh/groot <command>` and `bunx @apyrkh/groot <command>` SHALL run a command with no install. The README SHALL show the global install, the `npx` and `bunx` forms with their measured cost per call, and the instructions block.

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
- **THEN** a test renders every note and refusal in the one-shot form and fails when one holds `repeat` or `retry`

### Requirement: Check files
`groot check <file> [<file> …]` SHALL print the diagnostics text of the diagnostics spec for 1 to 20 files, for the content on disk at the time of the call. A call starts the language server and loads what the files import. No text of groot SHALL promise a speed. When the type check of a file did not finish within the wait, the file's section SHALL say so (the header `<file> — not finished`, then `(the type check did not finish in <N> s; errors may be missing)`), never `clean`.

#### Scenario: Clean files
- **WHEN** `groot check src/a.ts src/b.ts` runs and both files have no error or warning
- **THEN** stdout is `clean: src/a.ts, src/b.ts` and the exit code is 0

#### Scenario: Errors only
- **WHEN** `groot check src/a.ts --severity error` runs on a file with one error and two warnings
- **THEN** only the error is listed

#### Scenario: Too many files
- **WHEN** `groot check` gets 21 files
- **THEN** the result is a usage error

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

#### Scenario: The same note in both transports
- **WHEN** a symbol search in the shell leaves projects unloaded
- **THEN** the note is `(searched <n> of <m> projects; use a longer query, or rg for the rest)`, with no `repeat the command` clause: there is one transport and one text

### Requirement: Status command
`groot status` SHALL print which language servers groot finds for the workspace root of the call and where each comes from (see server-status "Found language servers" and "One-shot header"). It SHALL take no argument and no flag, SHALL start no language server, and SHALL exit 0. `groot --help` SHALL list it with its own line; the instructions block SHALL NOT.

#### Scenario: Status in a project
- **WHEN** `groot status` runs in a folder with a `node_modules/typescript` of version 7
- **THEN** stdout is the one-shot header, `language servers for <root> (found, not started):`, the `TypeScript` line and one line per engine, and no server process was started

#### Scenario: An argument
- **WHEN** `groot status src` runs
- **THEN** the result is a usage error with exit code 1, and no server process was started

#### Scenario: Same text over MCP
- **WHEN** the package is installed
- **THEN** it has no MCP server and no `groot_status` tool; `groot status` is the one way to see the found block

## REMOVED Requirements

### Requirement: Every command over both transports
**Reason**: The MCP transport is removed (owner, 2026-12-10). The shell command is the only transport.
**Migration**: Run the same command line in a shell. `groot status` replaces the `groot_status` MCP tool.
