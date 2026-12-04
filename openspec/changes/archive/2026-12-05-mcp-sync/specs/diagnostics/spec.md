## MODIFIED Requirements

### Requirement: Output format
The output SHALL list first, in the given order, every file that has something to report: a file with diagnostics of the chosen severity, a file that failed (see "Errors per file"), and a file whose type check did not finish within the wait (it keeps its note). Each such file section SHALL start with `<path> — <counts>` where counts is `N error(s)` and/or `N warning(s)` (and `N info`, `N hint` for `all`), or `not finished` for a file with no diagnostics whose type check did not finish, and be followed by one line per listed diagnostic: `<S> <line>:<col>  <code> <message>`. `S` is `E`, `W`, `I` or `H`. Positions are 1-based. Diagnostics are ordered by severity, then position. Messages are one line. Paths are relative to the working directory (see shell-command "Output and exit codes"). `severity` keeps its meaning: `error` lists errors, `warning` (default) errors and warnings, `all` also info and hints. A file with no diagnostics of the chosen severity is clean.

All other clean files SHALL be in one line after the file sections, before any trailing notes. With 1 to 5 clean files, the line names them in the given order: `clean: <path>, <path>`. With more than 5, it is only a count: `clean: <N> files`. When no file is clean, there is no clean line.

#### Scenario: Errors and warnings
- **WHEN** a file has one error and one warning
- **THEN** the header says `1 error, 1 warning` and the error line comes first

#### Scenario: Clean file
- **WHEN** one file is requested and it has no diagnostics of the chosen severity
- **THEN** the output is `clean: <path>`

#### Scenario: Noisy files first
- **WHEN** the files are a clean file, a file with errors and a missing file, in this order
- **THEN** the file with errors comes first, then the missing file, then `clean: <path>` for the clean file

#### Scenario: Up to 5 clean files
- **WHEN** one file has an error and two files are clean
- **THEN** the last line is `clean: <path>, <path>` with both paths in the given order

#### Scenario: More than 5 clean files
- **WHEN** one file has an error and 7 files are clean
- **THEN** the file with the error is listed, and the last line is `clean: 7 files`

#### Scenario: Stale clean file
- **WHEN** no diagnostics of a file arrived for its content within the wait
- **THEN** it keeps its own `<path> — not finished` section with the note `(the type check did not finish in <N> s; errors may be missing)`, and it is not in the clean line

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
- **THEN** the file's section ends with the note `(the type check did not finish in <N> s; errors may be missing)`, and the tool does not hang
