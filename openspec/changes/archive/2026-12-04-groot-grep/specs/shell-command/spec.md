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

## ADDED Requirements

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
