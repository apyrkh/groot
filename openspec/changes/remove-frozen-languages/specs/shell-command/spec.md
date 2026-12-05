## MODIFIED Requirements

### Requirement: One-shot load budget and notes
The shell command serves one call and exits, so it SHALL load more per call than the MCP server: up to 100 projects per workspace-wide search, 100 files in the dependents step and 200 open documents per server (the MCP server keeps 16, 12 and 50, because what it loads stays in memory for the session). Anything beyond SHALL stay marked: a name search that left holders unloaded SHALL be cut (the list, never a write), and a rename or move that left users of the name unsearched SHALL refuse and write nothing. A note or an error of a one-shot process SHALL NOT tell the agent to repeat the command; it SHALL say what was not covered and what the agent can do: search the named files as text, a longer query, `--dry-run` for the known edits, a change by hand, or a place. It SHALL NOT point to the other transport. A wait that a one-shot process cannot make up for later SHALL be longer than in the MCP server: `groot check` SHALL wait up to 30 s for the type check of a file (the MCP server: 5 s).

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

### Requirement: Output and exit codes
stdout SHALL carry the answer only. An error SHALL go to stderr, as every line of the error text (one line; two when the error ends with the text of a source line; a refused move also lists the lines that still name the old path), each starting with `groot: `, with nothing for it on stdout. Every path that groot prints (in an answer, a list, a note or an error) SHALL be relative to the working directory, as the paths in the arguments are; a path outside the workspace root SHALL be absolute. The core SHALL print paths this way itself: no pass over finished text SHALL rewrite them. A call with several targets (`def` with several names, `at` with several places) SHALL answer each target in order, with one empty line between the answers on stdout, and the error lines of each failed target on stderr; the other targets SHALL still be answered. Logs SHALL be off unless `GROOT_LOG` is set. Exit codes SHALL be: 0 for an answer, 1 for an error, 2 when a name has several matches and groot printed the list instead of an answer, 3 when `groot check` listed at least one diagnostic of severity error (still an answer: the text is the same). For `groot grep`, no hit is an answer: stdout `no hits`, exit 0 (an agent's shell tool reports a non-zero exit as a failure). With several targets: 1 when at least one failed, else 2 when at least one printed a list, else 0. `groot check` exits 0 when the answer lists no error (clean, or only warnings, info or hints, also with `--severity warning|all`), and 3 when it lists at least one error. As with several targets, it exits 1 when at least one file has no answer (not found, a failed server): the reason of each such file goes to stderr as an error line (`groot: <path> — <reason>`), as for a failed target of `def`, and the answered files stay on stdout. 1 wins over 3. A file that is `not finished` gives neither 1 nor 3 by itself. Apart from `check`, the exit code speaks of groot's call, not of the code.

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
- **WHEN** 14 packages import a function of `pkg-00`, the root has no tsconfig, and `groot rename makeThing makeStuff packages/pkg-00/src/index.ts:1` runs
- **THEN** stderr is one line that starts `groot: rename not started, nothing written:`, names the 2 files left out and `--dry-run`, and names neither a repeat nor an MCP tool; the exit code is 1, and no file changed

#### Scenario: Several targets, one failed
- **WHEN** `groot at src/store.ts:19 nope.ts:1 src/store.ts:1 --no-body` runs and line 1 is an import
- **THEN** stdout holds the answer for line 19, stderr is two lines, each starting `groot: ` (the missing file, then the top-level line), and the exit code is 1

#### Scenario: Check with errors
- **WHEN** `groot check src/cli.ts` runs and the file has one type error
- **THEN** stdout lists the error and the exit code is 3

#### Scenario: Check with a missing file
- **WHEN** `groot check src/broken.ts src/nope.ts` runs, the first file has one type error and the second does not exist
- **THEN** stdout lists the error, stderr is one line `groot: src/nope.ts — file not found`, and the exit code is 1
