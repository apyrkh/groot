# shell-command Specification

## Purpose
The `groot` shell command gives a coding agent in a shell the same code intelligence as the MCP tools: find uses, read a definition, outline a file, find symbols, rename a symbol and move a file, addressed by a symbol name, with one short answer per call.

## Requirements

### Requirement: Commands
The package SHALL ship a bin `groot` next to `groot-mcp`. It SHALL offer these commands, each a front end over the MCP tool named here, with the same core and the same output text unless this spec says otherwise:
- `groot refs <name> [file[:line]] [--offset N] [--limit N]`: `lsp_references`.
- `groot def <name> [file[:line]] [--no-body]`: `lsp_definition` with the body unless `--no-body`.
- `groot outline <file> [--depth N]`: `outline`.
- `groot symbols <query> [--limit N]`: `lsp_workspace_symbol`.
- `groot rename <old> <new> [file[:line]] [--dry-run]`: `lsp_rename`.
- `groot mv <from> <to> [--dry-run]`: `lsp_move_file`, with the same checks and refusals.
- `groot instructions`: prints the shell instructions block.
- `groot --help` or `-h`: the help text, at most 25 lines, one example per command. `groot --version`: the package version.

A `<name>` MAY be `Container.member` to match a member of one container. Files and paths in arguments SHALL be read relative to the working directory. The workspace root SHALL be the nearest folder with `.git` from the working directory, else the working directory. The MCP tools, their schemas and their output SHALL NOT change.

#### Scenario: Help
- **WHEN** `groot --help` runs
- **THEN** it prints at most 25 lines with one example line for each of `refs`, `def`, `outline`, `symbols`, `rename`, `mv`, `instructions`, and exits 0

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
stdout SHALL carry the answer only. An error SHALL be exactly one line on stderr, starting with `groot: `, with paths relative to the working directory (also the paths in the error text of a tool, which names them from the workspace root), and stdout empty. Logs SHALL be off unless `GROOT_LOG` is set. Exit codes SHALL be: 0 for an answer, 1 for an error, 2 when a name has several matches and groot printed the list instead of an answer. When `lsp_rename` refuses because files that use the name are in projects it left unloaded, the error SHALL say that nothing was written and that a repeat of the command does not get further (each run loads the same projects), and SHALL name the ways on: `--dry-run` for the known edits and a change by hand, or, when repeat calls can load the rest, a rename through the MCP server's `lsp_rename`.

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

### Requirement: Flags
Every argument that starts with `-` and is longer than one character SHALL be read as a flag. Known flags: `-h`, `--help`, `--version`, `--no-body`, `--dry-run`, `--depth N`, `--limit N`, `--offset N` (also `--flag=value`). `--offset` takes an integer of 0 or more (0 is the first page, as no offset); the other integer flags take a positive one. A flag that the command does not take, an unknown flag, or a missing or invalid integer value SHALL be an error (exit 1), so a typo never turns a dry run into a write.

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
2. A list with one line per usage form, `` `example` - one-line description ``. A command MAY have several lines when its forms differ in a useful way (`refs` with and without a file, `def` with `--no-body`, `rename` and `mv` with and without `--dry-run`, `outline` with `--depth 1`). Every one of `def`, `refs`, `outline`, `symbols`, `rename`, `mv` SHALL be shown; where it helps, a line says what it replaces (`cat`, `rg <name>`, `sed -i`, `git mv`). `instructions` SHALL NOT be in the block.
3. One line on several matches: groot prints one ready command per match and exits with code 2; run the right one.
4. `groot --help` as the last line.

It SHALL hold no paths, user names or repo facts, and SHALL be at most 350 tokens (o200k_base as a proxy). It SHALL NOT change the MCP instructions block or the server guide. `groot --help` SHALL use the same line shape (form, ` - `, description) where it fits its 25 lines.

#### Scenario: Printed block
- **WHEN** `groot instructions` runs
- **THEN** stdout equals the shipped file and the exit code is 0

#### Scenario: Shape
- **WHEN** the tests run
- **THEN** a test checks the header, the intro line, one `` `groot …` - … `` line per form for every command, the exit code 2 line, and `groot --help` as the last line

#### Scenario: Budget
- **WHEN** the tests run
- **THEN** a test counts the block tokens and fails above 350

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
