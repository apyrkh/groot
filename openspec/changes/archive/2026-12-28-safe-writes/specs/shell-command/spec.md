# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
