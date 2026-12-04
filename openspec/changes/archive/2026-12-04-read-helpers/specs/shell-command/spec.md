## MODIFIED Requirements

### Requirement: Commands
The package SHALL ship a bin `groot` next to `groot-mcp`. It SHALL offer these commands, each a front end over the MCP tool named here, with the same core and the same output text unless this spec says otherwise:
- `groot refs <name> [file[:line]] [--offset N] [--limit N]`: `lsp_references`.
- `groot def <name> [file[:line]] [<name> [file[:line]] …] [--no-body]`: `lsp_definition` with the body unless `--no-body`, for each name (see "Several names in def").
- `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the symbol around each line, from `outline` (see "Symbol around a line").
- `groot outline <file> [--depth N]`: `outline`.
- `groot symbols <query> [--limit N]`: `lsp_workspace_symbol`.
- `groot rename <old> <new> [file[:line]] [--dry-run]`: `lsp_rename`.
- `groot mv <from> <to> [--dry-run]`: `lsp_move_file`, with the same checks and refusals.
- `groot instructions`: prints the shell instructions block.
- `groot --help` or `-h`: the help text, at most 28 lines, one example per command, and the file rule of `def`. `groot --version`: the package version.

`refs`, `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. Files and paths in arguments SHALL be read relative to the working directory. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. The MCP tools, their schemas and their output SHALL NOT change; `outline` MAY return data for the shell (the file's lines and every symbol, the locals of functions kept), which the MCP server does not send.

#### Scenario: Help
- **WHEN** `groot --help` runs
- **THEN** it prints at most 28 lines with one example line for each of `refs`, `def`, `at`, `outline`, `symbols`, `rename`, `mv`, `instructions`, and exits 0

#### Scenario: Move a file
- **WHEN** `groot mv src/a.ts src/b.ts` runs in a fixture where two files import `./a`
- **THEN** the file is moved, both imports are updated, the output is the `lsp_move_file` text, and the exit code is 0

#### Scenario: Move refused
- **WHEN** `groot mv` targets a path that `lsp_move_file` refuses (for example an existing file)
- **THEN** nothing is written, the reason is one line on stderr, and the exit code is 1

#### Scenario: Same output as the tool
- **WHEN** `groot refs <name> <file>:<line>` runs
- **THEN** stdout is the `lsp_references` text for that place, followed by a newline

### Requirement: Output and exit codes
stdout SHALL carry the answer only. An error SHALL be exactly one line on stderr, starting with `groot: `, with paths relative to the working directory (also the paths in the error text of a tool, which names them from the workspace root), and stdout empty. A call with several targets (`def` with several names, `at` with several places) SHALL answer each target in order, with one empty line between the answers on stdout, and one stderr line starting with `groot: ` for each target that failed; the other targets SHALL still be answered. Logs SHALL be off unless `GROOT_LOG` is set. Exit codes SHALL be: 0 for an answer, 1 for an error, 2 when a name has several matches and groot printed the list instead of an answer. With several targets: 1 when at least one failed, else 2 when at least one printed a list, else 0. When `lsp_rename` refuses because files that use the name are in projects it left unloaded, the error SHALL say that nothing was written and that a repeat of the command does not get further (each run loads the same projects), and SHALL name the ways on: `--dry-run` for the known edits and a change by hand, or, when repeat calls can load the rest, a rename through the MCP server's `lsp_rename`.

#### Scenario: Missing file
- **WHEN** `groot outline nope.ts` runs and the file does not exist
- **THEN** stderr is exactly one line, `groot: file not found: nope.ts`, stdout is empty, and the exit code is 1

#### Scenario: Unknown name
- **WHEN** `groot refs noSuchName` runs
- **THEN** stderr is one line that names `groot symbols` as the next step, and the exit code is 1

#### Scenario: Tool error from a subfolder
- **WHEN** `groot mv greet.ts ../body.ts` runs in `src/lib` and `src/body.ts` exists
- **THEN** stderr is `groot: newPath exists: ../body.ts`, not `src/body.ts`

#### Scenario: Rename with more importing packages than one run loads
- **WHEN** 14 packages import a function of `pkg-00`, the root has no tsconfig, and `groot rename makeThing makeStuff packages/pkg-00/src/index.ts:1` runs
- **THEN** stderr is one line that starts `groot: rename not started, nothing written:`, names the 2 files left out (`in projects or files that one groot run did not load`), says a repeat does not get further and names `--dry-run` and `lsp_rename`, the exit code is 1, and no file changed

#### Scenario: Several targets, one failed
- **WHEN** `groot at src/store.ts:19 nope.ts:1 src/store.ts:1 --no-body` runs and line 1 is an import
- **THEN** stdout holds the answer for line 19, stderr is two lines, each starting `groot: ` (the missing file, then the top-level line), and the exit code is 1

### Requirement: Shell instructions block
groot SHALL ship an instructions block for a user's agent instruction file. It SHALL have one source in the code. `groot instructions` SHALL print it, the package SHALL ship it as `skills/groot/shell-instructions.md`, and the README SHALL hold it verbatim; a test SHALL fail when a copy differs from the source. Its shape (user decision, 2026-12-04), after a header line:
1. One line that says what `groot` is and when to use it: TypeScript and JavaScript code, when the agent knows a symbol name, subagents too, smaller and more exact than `rg` or `cat`.
2. A list with one line per usage form, `` `example` - one-line description ``. A command MAY have several lines when its forms differ in a useful way (`refs` with and without a file, `def` with `--no-body` and with several names, `rename` and `mv` with and without `--dry-run`, `outline` with `--depth 1`). Every one of `def`, `at`, `refs`, `outline`, `symbols`, `rename`, `mv` SHALL be shown; where it helps, a line says what it replaces (`cat`, `sed -n`, `rg <name>`, `sed -i`, `git mv`). `instructions` SHALL NOT be in the block.
3. One line on several matches: groot prints one ready command per match and exits with code 2; run the right one.
4. `groot --help` as the last line.

It SHALL hold no paths, user names or repo facts, and SHALL be at most 410 tokens (o200k_base as a proxy). It SHALL NOT change the MCP instructions block or the server guide. `groot --help` SHALL use the same line shape (form, ` - `, description) where it fits its 28 lines.

#### Scenario: Printed block
- **WHEN** `groot instructions` runs
- **THEN** stdout equals the shipped file and the exit code is 0

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks the header, the intro line, one `` `groot …` - … `` line per form for every command, the exit code 2 line, and `groot --help` as the last line

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the block tokens and fails above 410

## ADDED Requirements

### Requirement: Symbol around a line
`groot at <file>:<line>` SHALL print the smallest named symbol that holds the line, found in the language server's document symbols (what `outline` uses), with no text heuristics for the range. An optional `:column` after the line SHALL be accepted and ignored. A symbol SHALL count unless it has no name (the server names it in angle brackets, such as `<function>`) or it is a value (not a function, method, constructor, class, interface, type, enum or namespace) inside a function or inside a value; so locals and the properties of an object literal do not count, a top-level variable and a class field do. Among overlapping siblings the smallest range wins. There SHALL be no automatic widening: a one-line symbol is the answer.

The answer SHALL be a header line `<file>:<line>[,<line>…] → <kind> <name> (lines <a>-<b>)`, followed by ` in <kind> <name> (lines <c>-<d>)` naming the next symbol that counts around it (absent at the top level), with the file as typed; then the source in the form of `def` (2-space prefix, cut at 60 lines with a pointer), or with `--no-body` the source line of the symbol's name.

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

### Requirement: Several names in def
`groot def` SHALL take several names: `groot def <name> [<file>[:<line>]] [<name> [<file>[:<line>]] …]`. The first argument SHALL be a name. Each later argument SHALL be the file of the name before it when it contains a path separator, ends in `:<line>`, or names an existing file (not a folder); otherwise it SHALL be a name. A name never holds a `/` or a `:`, so the rule never reads a name with a place as a file; a dotted name that ends like a file name (`event.ts`) is a name unless that file exists. A file that does not follow a name (a file after a file) SHALL be a usage error before any call. The help SHALL state this rule.

Each name SHALL be resolved and answered in order, exactly as a single `groot def` of it would answer (same text, same list with ready commands, same error line), all in one process with one language server start. `--no-body` SHALL apply to every name. A call with one name SHALL behave exactly as before.

#### Scenario: Names, a file and a list
- **WHEN** `groot def greet urlOf src/client/types.ts mergePath --no-body` runs and `mergePath` has two matches
- **THEN** stdout is the answer of `groot def greet --no-body`, an empty line, the answer of `groot def urlOf src/client/types.ts --no-body`, an empty line, and the list for `mergePath`; the exit code is 2

#### Scenario: Dotted and `$` names
- **WHEN** `groot def Store.add '$state' run src/x.ts:7` runs
- **THEN** `Store.add` and `$state` are names, and `src/x.ts:7` is the place of `run`

#### Scenario: A name equal to a file name
- **WHEN** `groot def run build` runs and a file `build` exists in the working directory
- **THEN** `build` is the file of `run`

#### Scenario: A folder is not a file
- **WHEN** `groot def compile build` runs and `build` is a folder
- **THEN** `build` is a second name

#### Scenario: A missing file
- **WHEN** `groot def run nope.ts:3` runs and `nope.ts` does not exist
- **THEN** stderr is `groot: file not found: nope.ts` and the exit code is 1
- **WHEN** `groot def run nope.ts` runs and `nope.ts` does not exist
- **THEN** `nope.ts` is a second name: stdout is the answer for `run`, stderr is the `no symbol named "nope.ts"` line, and the exit code is 1

#### Scenario: A dotted name that ends like a file name
- **WHEN** `groot def event.ts` or `groot def run event.ts` runs and no file `event.ts` exists
- **THEN** `event.ts` is a name (member `ts` of `event`)

#### Scenario: An unknown name among others
- **WHEN** `groot def noSuchName greet` runs
- **THEN** stdout is the answer for `greet`, stderr is the `no symbol named "noSuchName"` line, and the exit code is 1
