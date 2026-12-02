## MODIFIED Requirements

### Requirement: Input
`lsp_rename` SHALL take the common position input (`file`, `line`, `symbol`, `column`, `occurrence`; only `file` required), `newName` (required, not empty, no whitespace) and `dryRun` (default false). The symbol SHALL be resolved by the A2 rules, or, without `line`, as a name declared in `file` (position-resolution, "Name in a file without line"); several matches SHALL fail before any edit is asked for.

#### Scenario: Bad new name
- **WHEN** `newName` is empty or has whitespace
- **THEN** the result is an input error and nothing is sent to the server

#### Scenario: Same name
- **WHEN** `newName` equals the current name
- **THEN** the result is an error saying the name is unchanged, and nothing is written

#### Scenario: Ambiguous name
- **WHEN** `line` is not given and `symbol` matches two declarations in `file`
- **THEN** the result lists both, no rename is asked for, and nothing is written
