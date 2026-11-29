# diagnostics Specification

## Purpose
`lsp_diagnostics`: errors and warnings for given files, always for the current disk content.

## Requirements

### Requirement: Input
`lsp_diagnostics` SHALL take `files` (array of 1 to 20 paths, absolute or relative to the workspace root) and `severity` (`error`, `warning` or `all`; default `warning`, meaning errors and warnings). Duplicate paths SHALL be reported once.

#### Scenario: Default severity
- **WHEN** `severity` is omitted
- **THEN** errors and warnings are listed and info and hints are not

#### Scenario: Too many files
- **WHEN** `files` has 21 entries or none
- **THEN** the result is an input error

### Requirement: Output format
For each file, in the given order, the output SHALL start with `<path> — <counts>` where counts is `clean` or `N error(s)` and/or `N warning(s)` (and `N info`, `N hint` for `all`), and be followed by one line per diagnostic: `<S> <line>:<col>  <code> <message>`. `S` is `E`, `W`, `I` or `H`. Positions are 1-based. Diagnostics are ordered by severity, then position. Messages are one line. Paths are relative to the root.

#### Scenario: Errors and warnings
- **WHEN** a file has one error and one warning
- **THEN** the header says `1 error, 1 warning` and the error line comes first

#### Scenario: Clean file
- **WHEN** a file has no diagnostics of the chosen severity
- **THEN** the output is `<path> — clean`

### Requirement: Fresh in the same call
`lsp_diagnostics` SHALL sync every requested file with the disk first and SHALL return only diagnostics the server computed for the synced document version or a newer one. A cached result for an older version SHALL never be returned as current. The tool SHALL ask the server directly when it can (standard pull diagnostics, or the engine's own query); otherwise it SHALL wait for the push for that version, then for a quiet period, with a cap of 5 seconds. A change to a file that was not requested but that a requested file depends on SHALL show in the result of the same call.

#### Scenario: Edit on disk
- **WHEN** a file is edited on disk to add a type error and `lsp_diagnostics` is called
- **THEN** the result lists the new error

#### Scenario: Fix on disk
- **WHEN** a file with an error is fixed on disk and `lsp_diagnostics` is called
- **THEN** the result says `clean`

#### Scenario: Dependency edited on disk
- **WHEN** a file imported by an open file is edited on disk so that the open file no longer compiles, and `lsp_diagnostics` is called for the open file
- **THEN** the result lists the new error

#### Scenario: Dependency groot never opened
- **WHEN** a file that groot never opened, imported by a requested file, is edited on disk just before the call
- **THEN** the result of that call lists the new error

#### Scenario: Timeout
- **WHEN** no diagnostics for the synced version arrive within the cap
- **THEN** the file's section ends with a note that the result may be stale, and the tool does not hang

### Requirement: Truncation
At most 50 diagnostics SHALL be printed per file. Beyond that, the file section SHALL end with `+N more` and a hint to narrow with `severity` or to fix the first ones. The header counts SHALL cover all diagnostics.

#### Scenario: Many errors
- **WHEN** a file has 60 errors
- **THEN** 50 lines are printed, the header says `60 errors`, and a `+10 more` line follows

### Requirement: Errors per file
A file that does not exist, is not a file, or has no provider SHALL give a one-line section `<path> — <reason>` without failing the other files. The result SHALL have `isError: true` only when every file failed.

#### Scenario: One missing file
- **WHEN** one of two files does not exist
- **THEN** the other file is still reported, and the missing one says `file not found`
