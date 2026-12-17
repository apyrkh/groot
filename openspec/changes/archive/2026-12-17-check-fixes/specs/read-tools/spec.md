# Spec Delta

## MODIFIED Requirements

### Requirement: lsp_definition output
`lsp_definition` SHALL print `<symbol> → <path>:<line>:<col>` and, on the next line, the trimmed source line of the definition (at most 120 characters). For `kind` `definition` and `type` without `body`, a shown target whose file has a symbol at the target (the symbol rule of `body` below) SHALL get ` (lines <a>-<b>)` at the end of its arrow line, and its signature: the source lines from the target line on, until the round brackets opened on those lines (outside strings and comments) are closed, at most 10 lines, each trimmed and cut at 120 characters, with a last line `  …` when the brackets are still open after 10 lines. A target without a symbol keeps the one source line. Paths are relative to the workspace root; a path outside the root is printed absolute. Several definitions SHALL be listed, at most 5 per page, followed by `+N more → --offset <next>`. No result SHALL print `no definition found for <symbol> at <line>:<col>`.

`lsp_definition` SHALL take an optional boolean `body` (default false). With `body: true`:

- The body target is the shown target whose symbol has the most lines; ties go to the first. A target's symbol is the deepest `textDocument/documentSymbol` entry of the target file (any depth) whose `selectionRange` holds the target position. The target file SHALL be synced without a second readiness wait.
- When the symbol at a one-line target has same-name, same-kind siblings (an overload signature that the server lists beside the implementation), the largest of them (the implementation) is the target's symbol.
- The body target's arrow line SHALL end with ` (lines <a>-<b>)`, the symbol's `range`, and its position SHALL be that of the symbol whose lines are shown (the implementation's name for an overload signature). Its source line SHALL be replaced by the lines of that range, each indented two spaces, with no line numbers, each cut at 200 characters with `…`.
- A body of at most 80 lines SHALL be printed whole. A longer body SHALL print its first 60 lines, and the next line SHALL be `  +<K> more lines → read lines <a>-<b>` for the lines not shown, with ` or groot outline` added when the symbol has members. So a cut always hides more than 20 lines. `brief --body` prints bodies by the same rule. `groot at` prints a body of at most 80 lines whole by this rule, and a window instead of a cut for a longer one (see shell-command "Symbol around a line").
- The other targets SHALL keep the two-line form.
- When no shown target has a symbol, the answer SHALL be the one without `body`, followed by `(no body: the server has no symbol at the definition)`. A target outside the workspace files (a non-file URI) SHALL get `(no body: library source)` instead.

`body` SHALL apply to every `kind`.

#### Scenario: Single definition
- **WHEN** the symbol is imported from another file
- **THEN** the output is the arrow line with `(lines a-b)` and the signature line of the declaration

#### Scenario: Multi-line signature
- **WHEN** `groot def drawShots --no-body` runs and `export const drawShots = (` opens a parameter list on line 3 that closes on line 7 with `): void => {`, and the body ends on line 10
- **THEN** the arrow line is `drawShots → a.ts:3:14 (lines 3-10)` and lines 3 to 7 follow, each indented two spaces

#### Scenario: One-line declaration
- **WHEN** `groot def LIMIT --no-body` runs on `export const LIMIT = 42;` on line 19
- **THEN** the output is `LIMIT → a.ts:19:14 (lines 19-19)` and `  export const LIMIT = 42;`

#### Scenario: Cross-package definition
- **WHEN** the symbol comes from another package of the monorepo
- **THEN** the path is relative to the monorepo root

#### Scenario: No definition
- **WHEN** the server returns no location
- **THEN** the output is the `no definition found` line

#### Scenario: Body of a function
- **WHEN** `body` is true and the definition is a 12-line function declared as an arrow function in a const
- **THEN** the arrow line ends with `(lines a-b)` for the whole declaration, and the 12 lines follow, indented two spaces

#### Scenario: Body over the cap
- **WHEN** `body` is true and the definition is a class of 500 lines
- **THEN** 60 lines are printed, then `+440 more lines → read lines <a>-<b> or groot outline`

#### Scenario: Body a little over 60 lines
- **WHEN** `body` is true and the definition is a function of 65 lines
- **THEN** all 65 lines are printed and there is no cut line

#### Scenario: Body just over the soft cap
- **WHEN** `body` is true and the definition is a function of 81 lines
- **THEN** 60 lines are printed, then `+21 more lines → read lines <a>-<b>`

#### Scenario: Overloads
- **WHEN** `body` is true and the server returns an overload signature and the implementation as targets
- **THEN** the body is that of the implementation, and the signature target keeps its one-line form

#### Scenario: Overload signature only
- **WHEN** `body` is true and the server returns only the matching overload signature, and the implementation follows it in the file
- **THEN** the arrow line gives the implementation's position and `(lines a-b)` of the implementation, and its lines follow

#### Scenario: No symbol at the target
- **WHEN** `body` is true and the target file has no document symbol at the target
- **THEN** the answer is the plain one, followed by `(no body: the server has no symbol at the definition)`

#### Scenario: Body off by default
- **WHEN** `body` is not given
- **THEN** no body is printed: each shown target with a symbol has its arrow line with `(lines a-b)` and its signature lines, and the other targets keep the two-line form
