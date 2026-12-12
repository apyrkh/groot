## MODIFIED Requirements

### Requirement: Commands
NOTE FOR THE BUILDER (task 1.1): copy the full requirement from `openspec/specs/shell-command/spec.md` and change: the `brief` line to `groot brief <name> [<place>] [<name> [<place>] …] [--body]`; the sentence about one target to "`refs`, `impl`, `hover`, `rename` and `mv` SHALL take one target". Keep the rest.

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
