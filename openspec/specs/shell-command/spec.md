# shell-command Specification

## Purpose
The `groot` command line is the one API of groot: find uses, read a definition, outline a file, find symbols, search text, check files, rename a symbol and move a file, addressed by a symbol name, with one short answer per call. An agent sends it in a shell (the `groot` bin) or over MCP (the `groot` tool); both give the same text.

## Requirements

### Requirement: Commands
The package SHALL ship a bin `groot` next to `groot-mcp`. It SHALL offer these commands, each a front end over the MCP tool named here, with the same core and the same output text unless this spec says otherwise:
- `groot refs <name> [file[:line]] [--offset N] [--limit N]`: `lsp_references`.
- `groot def <name> [file[:line]] [<name> [file[:line]] …] [--no-body]`: `lsp_definition` with the body unless `--no-body`, for each name (see "Several names in def").
- `groot at <file>:<line> [<file>:<line> …] [--no-body]`: the symbol around each line, from `outline` (see "Symbol around a line").
- `groot outline <file> [--depth N]`: `outline`.
- `groot symbols <query> [--limit N]`: `lsp_workspace_symbol`.
- `groot rename <old> <new> [file[:line]] [--dry-run]`: `lsp_rename`.
- `groot mv <from> <to> [--dry-run]`: `lsp_move_file`, with the same checks and refusals.
- `groot grep <pattern> [path …] [-F] [-i] [-w] [--tests] [--files] [--limit N] [--offset N]`: a text search; hits in TS/JS files are shown under their enclosing symbol from `outline` (see "Text search").
- `groot instructions`: prints the shell instructions block.
- `groot --help` or `-h`: the help text, at most 28 lines, one example per command, the file rule of `def`, and the pattern flavor of `grep`. `groot --version`: the package version.

`refs`, `rename` and `mv` SHALL take one target. A `<name>` MAY be `Container.member` to match a member of one container. Files and paths in arguments SHALL be read relative to the working directory. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. The MCP tools, their schemas and their output SHALL NOT change; `outline` MAY return data for the shell (the file's lines and every symbol, the locals of functions kept), which the MCP server does not send.

#### Scenario: Help
- **WHEN** `groot --help` runs
- **THEN** it prints at most 28 lines with one example line for each of `refs`, `def`, `at`, `outline`, `symbols`, `rename`, `mv`, `grep`, `instructions`, and exits 0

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
stdout SHALL carry the answer only. An error SHALL be exactly one line on stderr, starting with `groot: `, with paths relative to the working directory (also the paths in the error text of a tool, which names them from the workspace root), and stdout empty. A call with several targets (`def` with several names, `at` with several places) SHALL answer each target in order, with one empty line between the answers on stdout, and one stderr line starting with `groot: ` for each target that failed; the other targets SHALL still be answered. Logs SHALL be off unless `GROOT_LOG` is set. Exit codes SHALL be: 0 for an answer, 1 for an error, 2 when a name has several matches and groot printed the list instead of an answer. For `groot grep`, no hit is an answer: stdout `no hits`, exit 0 (an agent's shell tool reports a non-zero exit as a failure). With several targets: 1 when at least one failed, else 2 when at least one printed a list, else 0. When `lsp_rename` refuses because files that use the name are in projects it left unloaded, the error SHALL say that nothing was written and that a repeat of the command does not get further (each run loads the same projects), and SHALL name the ways on: `--dry-run` for the known edits and a change by hand, or, when repeat calls can load the rest, a rename through the MCP server's `lsp_rename`.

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

### Requirement: Flags
Every argument that starts with `-` and is longer than one character SHALL be read as a flag, except after `--`: every later argument SHALL be positional (a `grep` pattern may start with `-`). Known flags: `-h`, `--help`, `--version`, `--no-body`, `--dry-run`, `--depth N`, `--limit N`, `--offset N`, and for `grep` only `-F`/`--fixed`, `-i`/`--ignore-case`, `-w`/`--word`, `-n`/`--line-number` (accepted, no effect: lines are always numbered), `--tests`, `--files` (also `--flag=value`). A short flag of `grep` given to another command SHALL be `unknown flag "<flag>"`, as typed. `--offset` takes an integer of 0 or more (0 is the first page, as no offset); the other integer flags take a positive one. A flag that the command does not take, an unknown flag, or a missing or invalid integer value SHALL be an error (exit 1), so a typo never turns a dry run into a write.

#### Scenario: Short flag is not a name
- **WHEN** `groot refs -n mergePath` runs
- **THEN** the error is `groot: unknown flag "-n"; run groot --help` and the exit code is 1

#### Scenario: Typo in dry run
- **WHEN** `groot rename a b --dryrun` runs
- **THEN** nothing is written and the exit code is 1

#### Scenario: Paging hint works as a flag
- **WHEN** a `groot refs` answer ends with `offset=30` in its "more" line and the agent runs the same command with `--offset=30`
- **THEN** the next page is printed

#### Scenario: Offset zero
- **WHEN** `groot refs <name> --offset 0` runs
- **THEN** the output is the same as without `--offset`

#### Scenario: Pattern after --
- **WHEN** `groot grep --files -- -> src` runs
- **THEN** `->` is the pattern and `src` the path

### Requirement: Name resolution
A command that takes a `<name>` SHALL find the place as follows:
- With `file:line`: that place, by the usual line and ±3 lines search.
- With a file and no line: the declarations of the name in that file (from the workspace symbol search). If the file has none, the matches of the name in the file in order, at most 200, each resolved by the language server to its definition; a match the server does not resolve (for example in a comment or a string) SHALL be skipped. Matches that resolve to the same definition SHALL count as one match. A name is a whole word by the characters the language provider says make up names (`$` and `_` for TypeScript and JavaScript; letters, digits and `_` when the provider says nothing). If none resolves, the error says so and asks for `file:line`; when the file has more than 200 matches, the error SHALL say that only the first 200 were checked and ask for `file:line`, and it SHALL NOT say that the name has no use in the file. When some resolve and the file has more than 200 matches, the result SHALL be the list (never one match), with the cut header.
- With no file: the workspace symbol search, kept to exact matches of the name, all of them whatever the limit of the tool text. Several entries with the same name in the same file (overloads, merged declarations) SHALL count as one match.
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
groot SHALL never choose among several matches, for any command (`refs`, `def`, `rename`), whatever the tiers. Several matches SHALL print the list (see "Ranking and list") and exit 2, with nothing written. With a file and no line, several declarations of the name in that file, or matches in that file that resolve to more than one definition, SHALL be listed the same way. `mv` takes paths only and SHALL behave as `lsp_move_file`.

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

### Requirement: Shell instructions block
groot SHALL ship an instructions block for a user's agent instruction file. It SHALL have one source in the code. `groot instructions` SHALL print it, the package SHALL ship it as `skills/groot/shell-instructions.md`, and the README SHALL hold it verbatim; a test SHALL fail when a copy differs from the source. Its shape (user decision, 2026-12-04), after a header line:
1. One line that says what `groot` is and when to use it: TypeScript and JavaScript code, when the agent knows a symbol name, subagents too, smaller and more exact than `rg` or `cat`.
2. A list with one line per usage form, `` `example` - one-line description ``. A command MAY have several lines when its forms differ in a useful way (`refs` with and without a file, `def` with `--no-body` and with several names, `rename` and `mv` with and without `--dry-run`, `outline` with `--depth 1`). Every one of `def`, `at`, `grep`, `refs`, `outline`, `symbols`, `rename`, `mv` SHALL be shown; where it helps, a line says what it replaces (`cat`, `sed -n`, `rg -n`, `rg <name>`, `sed -i`, `git mv`). `instructions` SHALL NOT be in the block.
3. One line on several matches: groot prints one ready command per match and exits with code 2; run the right one.
4. `groot --help` as the last line.

It SHALL hold no paths, user names or repo facts, and SHALL be at most 450 tokens (o200k_base as a proxy). It SHALL NOT change the MCP instructions block or the server guide. `groot --help` SHALL use the same line shape (form, ` - `, description) where it fits its 28 lines.

#### Scenario: Printed block
- **WHEN** `groot instructions` runs
- **THEN** stdout equals the shipped file and the exit code is 0

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks the header, the intro line, one `` `groot …` - … `` line per form for every command, the exit code 2 line, and `groot --help` as the last line

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the block tokens and fails above 450

### Requirement: Installation
A global install (`npm i -g groot-mcp` or `bun add -g groot-mcp`) SHALL put both `groot-mcp` and `groot` on PATH. The README SHALL show the global install for the shell command, the `npx` and `bunx` forms that need no install with their measured cost per call, and the instructions block.

#### Scenario: Packed bins
- **WHEN** the package is packed and installed globally into an empty prefix
- **THEN** `groot --version` and `groot --help` run and exit 0

### Requirement: Output locked
The help text, the list, the errors and the `instructions` output SHALL be locked by golden tests, like the MCP tool output.

#### Scenario: Golden change
- **WHEN** a change alters one of these outputs and the golden file is not updated
- **THEN** a test fails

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

### Requirement: One-shot load budget and notes
The shell command serves one call and exits, so it SHALL load more per call than the MCP server: up to 100 projects per workspace-wide search, 100 files in the dependents step and 200 open documents per server (the MCP server keeps 16, 12 and 50). Anything beyond SHALL stay marked: a name search that left holders unloaded SHALL be cut (the list, never a write), and a rename or move that left users of the name unsearched SHALL refuse and write nothing. A note or an error of the shell SHALL NOT tell the agent to repeat the call or to retry; it SHALL say what was not covered and what the agent can do: search the named files as text, a longer query, `--dry-run` for the known edits, a change by hand, or a file or `file:line`. It SHALL name the shell flag `--dry-run`, not `dryRun=true`. MCP text SHALL keep its wording where a repeat call really loads more.

#### Scenario: A name used in 30 packages
- **WHEN** 30 packages import a function declared in one package, none has a root config, and `groot refs <name>` runs
- **THEN** the references are printed with exit code 0, and `groot rename <name> <new>` renames every importer

#### Scenario: More importing packages than the budget
- **WHEN** 106 packages import the function, and `groot rename <name> <new> <file>:<line>` runs
- **THEN** stderr is one line that starts `groot: rename not started, nothing written:` and says that a repeat does not get further, the exit code is 1, and no file changed; `groot rename <name> <new>` prints the cut list with exit code 2

#### Scenario: Dry run notes
- **WHEN** `groot rename <name> <new> <file>:<line> --dry-run` leaves files unsearched
- **THEN** the last note says that one groot run did not load these projects, that a repeat does not get further, and to search these files as text; it does not say `repeat the call`

#### Scenario: Symbols past the budget
- **WHEN** `groot symbols <name>` leaves projects unloaded
- **THEN** the note is `(searched <n> of <m> projects; one groot run loads no more: use a longer query, or rg for the rest)`

### Requirement: Text search
`groot grep <pattern> [path …]` SHALL search the text of files inside groot, with no external search tool.
- **Pattern:** a JavaScript regular expression with the `u` flag, matched per line (`^` and `$` hold per line; no match spans lines). Lines end at `\r\n`, `\r` or `\n`, as the language server counts them; a final line break starts no empty line, and a BOM is not part of line 1 (as ripgrep). The search SHALL run where it can be stopped and SHALL stop after 10 s of search time (reads do not count) with the error `the search for "<pattern>" was stopped after 10 s: …` that names backtracking and `-F`, exit 1; it SHALL never hang. `-F` SHALL take the pattern as a literal string, `-i` SHALL ignore case, `-w` SHALL keep only matches with no letter, digit or `_` right before or after. An invalid pattern (including ripgrep-only syntax such as `(?i)`, `\A`, `\z`) SHALL be one error line `invalid pattern "<pattern>": <reason>; groot grep takes a JavaScript regex (…)`, exit 1.
- **Files:** the files of the tree scan (in a git work tree: tracked and untracked files that git does not ignore; without the provider's ignored folders), TS/JS and all others, inside the scope. The scope SHALL be the working directory, or the given paths: a folder keeps the scanned files under it; a file is searched even when the scan leaves it out. A missing path SHALL be `file not found: <path>`; a folder with no scanned file under it SHALL be an error, not "no hits", and so SHALL a folder outside the workspace. In a git work tree, files that git keeps under a folder the provider skips (`dist`, `build`…) SHALL be searched only when a path argument is that folder or inside it; otherwise their hits SHALL be left out with one line `+<n> hits in <m> files under <folders> left out (a folder groot skips): add it as a path`. Files over 8 MB SHALL NOT be read, and binary files (a NUL byte) SHALL NOT be shown; a note SHALL give the count of each and name up to 3 of them. When the walk limit cut the listing, a note SHALL say so.
- **Tests:** files that the provider names test files SHALL be left out unless `--tests`, or named as an argument. When hits were left out, one line SHALL say `+<n> hits in <m> test files left out: add --tests`.
- **Hits:** a hit is a line with a match. The answer SHALL start with `<n> hits in <m> files`, with ` (showing a-b)` when the page is not all of them, or be `no hits`. Files SHALL be in this order: TS/JS files, then the others after one line `-- not TS/JS: text only --`; inside each part, files outside tests first, then by path. Paths SHALL be relative to the working directory.
- **Structure:** in a TS/JS file, hits SHALL be grouped under the smallest symbol that holds the line, by the rule of "Symbol around a line" on the server's document symbols, with a header `  <kind> <name> (lines <a>-<b>)` and ` in <kind> <name>` for the next symbol around it; hits outside every symbol SHALL be under `  top level`. Groups SHALL be in the order of their first hit. A hit line SHALL be `    <line>: <text>`. Hits of other files, and of TS/JS files without symbols, SHALL be `  <line>: <text>`. A hit SHALL never be shown under a symbol that the server did not give.
- **Text:** the source line, trimmed, cut at 100 characters with `…`; when the first match ends past that, the cut SHALL start up to 30 characters before the match, with a leading `…`.
- **Size:** at most `--limit` hits (default 50) from `--offset` (default 0), in display order. When hits are left, the line `+<n> more hits in <m> files → offset=<k>, or narrow with a path` SHALL follow. An offset past the end SHALL say so (exit 0).
- **Bound:** symbols SHALL be asked for at most 100 TS/JS files per call (the one-shot budget of files one step opens), in display order; hits in further files SHALL be shown without symbols, with the note `(symbols for the first 100 TS/JS files only: hits in <n> more files are shown without them)`. A file whose symbols the server could not give SHALL be shown without them, with a note.
- **`--files`:** one line per file, `<path> (<hits>)`, paged by file with `--limit` and `--offset`, with the same header, separator and notes; it SHALL start no language server.
- **Exit:** 0 with an answer, hits or `no hits`; 1 on an error (stdout empty, one stderr line).

#### Scenario: One hit in a one-line function
- **WHEN** `groot grep -F 'p.replace(/' src` runs and the match is on line 11, in the arrow function `clean` inside method `add`
- **THEN** stdout is `1 hit in 1 file`, `src/store.ts`, `  function clean (lines 11-11) in method add`, `    11: const clean = …`, and the exit code is 0

#### Scenario: Many hits in one symbol
- **WHEN** `groot grep full src/store.ts` runs and lines 10 and 12 match, both in method `add`
- **THEN** one header `  method add (lines 9-13) in class Store` is printed with both hit lines under it

#### Scenario: Top-level hits
- **WHEN** a file imports the searched name on line 1
- **THEN** that hit is under `  top level`, not under the next symbol

#### Scenario: A non-code file
- **WHEN** the pattern matches a Markdown file and TS files
- **THEN** the Markdown file comes after `-- not TS/JS: text only --`, its hits as `  <line>: <text>`

#### Scenario: Limit
- **WHEN** `groot grep mergePath --limit 2` runs and there are 10 hits
- **THEN** the header says `(showing 1-2)`, the last hit line is followed by `+8 more hits in 5 files → offset=2, or narrow with a path`, and `--offset=2` shows hits 3-4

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
