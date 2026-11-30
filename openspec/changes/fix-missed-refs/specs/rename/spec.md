## MODIFIED Requirements

### Requirement: Rename check and edit request
The tool SHALL open the dependent projects of the symbol and wait for readiness before it asks for the edit, so cross-package uses are included. When the server supports `prepareRename`, the tool SHALL call it first, and a refusal SHALL give a clear "cannot rename here" error. When the server rejects `newName` or the rename, its message SHALL be returned as an error and nothing written. When files that use the name lie in projects that are not loaded (see read-tools "Dependents before references"), a real rename SHALL refuse with a one-line reason that names the files (at most 5, with a count) and writes nothing; `dryRun` SHALL go on and show the same `not searched:` lines. The reason SHALL say how many repeat calls load the rest; when the files cannot all stay open at once, it SHALL say that repeat calls do not help and point to `dryRun` and a manual edit. When the walk limit was hit, the capped note SHALL be shown too. Files excluded by config (see py-provider) SHALL NOT cause a refusal: the rename goes on without them, and both a real rename and `dryRun` SHALL end with the same `not searched (excluded by config):` lines as references. The schema is unchanged.

#### Scenario: Not renameable position
- **WHEN** the position is not a renameable symbol (a keyword, a string, whitespace)
- **THEN** the result is an error that starts with `cannot rename`, and no file changes

#### Scenario: Invalid new name
- **WHEN** the server refuses `newName`
- **THEN** the result is an error with the reason and no file changes

#### Scenario: Server still warming up
- **WHEN** readiness hit its cap and `dryRun` is false
- **THEN** nothing is written and the result says to retry

#### Scenario: Only excluded files left out
- **WHEN** a Python config excludes `vendor/`, `vendor/lib.py` uses the name, and every other file that uses it is loaded
- **THEN** a real rename writes the edits, does not touch `vendor/lib.py`, and ends with `not searched (excluded by config): vendor/lib.py — N mentions`
