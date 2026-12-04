## MODIFIED Requirements

### Requirement: Input
`lsp_rename` SHALL take the common position input (`file`, `line`, `symbol`, `column`), `newName` (required, not empty, no whitespace) and `dryRun` (default false). The symbol SHALL be resolved by the A2 rules.

#### Scenario: Bad new name
- **WHEN** `newName` is empty or has whitespace
- **THEN** the result is the input error `bad new name: must not be empty or contain whitespace` and nothing is sent to the server

#### Scenario: Same name
- **WHEN** `newName` equals the current name
- **THEN** the result is an error saying the name is unchanged, and nothing is written

### Requirement: Rename check and edit request
The tool SHALL open the dependent projects of the symbol and wait for readiness before it asks for the edit, so cross-package uses are included. When the server supports `prepareRename`, the tool SHALL call it first, and a refusal SHALL give a clear "cannot rename here" error. When the server rejects `newName` or the rename, its message SHALL be returned as an error and nothing written. When files that use the name lie in projects that are not loaded (see read-tools "Dependents before references"), a real rename SHALL refuse with a one-line reason that names the files (at most 5, with a count) and writes nothing; a dry run SHALL go on and show the same `not searched:` lines. The reason SHALL start `rename not started, nothing written:` and SHALL name the way on with the flag: `use --dry-run for the edits known now and change the rest by hand`. In a process that stays alive (the MCP server), where a repeat loads more, it SHALL add the clause `repeat the command to load them (<N> more calls), or ` before that way; the clause SHALL be left out when the files cannot all stay open at once, and in a one-shot process. When the walk limit was hit, the capped note SHALL be shown too.

#### Scenario: Not renameable position
- **WHEN** the position is not a renameable symbol (a keyword, a string, whitespace)
- **THEN** the result is an error that starts with `cannot rename`, and no file changes

#### Scenario: Invalid new name
- **WHEN** the server refuses `newName`
- **THEN** the result is an error with the reason and no file changes

#### Scenario: Server still warming up
- **WHEN** readiness hit its cap and the call is not a dry run
- **THEN** nothing is written, and the result says that the server was still loading and names `--dry-run`
