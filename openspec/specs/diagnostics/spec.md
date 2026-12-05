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
The output SHALL list first, in the given order, every file that has something to report: a file with diagnostics of the chosen severity, a file that failed when every file failed (see "Errors per file"), and a file whose type check did not finish within the wait (it keeps its note). Each such file section SHALL start with `<path> — <counts>` where counts is `N error(s)` and/or `N warning(s)` (and `N info`, `N hint` for `all`), or `not finished` for a file with no diagnostics whose type check did not finish, and be followed by one line per listed diagnostic: `<S> <line>:<col>  <code> <message>`. `S` is `E`, `W`, `I` or `H`. Positions are 1-based. Diagnostics are ordered by severity, then position. Messages are one line. Paths are relative to the working directory (see shell-command "Output and exit codes"). `severity` keeps its meaning: `error` lists errors, `warning` (default) errors and warnings, `all` also info and hints. A file with no diagnostics of the chosen severity is clean.

All other clean files SHALL be in one line after the file sections, before any trailing notes. With 1 to 5 clean files, the line names them in the given order: `clean: <path>, <path>`. With more than 5, it is only a count: `clean: <N> files`. When no file is clean, there is no clean line.

#### Scenario: Errors and warnings
- **WHEN** a file has one error and one warning
- **THEN** the header says `1 error, 1 warning` and the error line comes first

#### Scenario: Clean file
- **WHEN** one file is requested and it has no diagnostics of the chosen severity
- **THEN** the output is `clean: <path>`

#### Scenario: Noisy files first
- **WHEN** the files are a clean file, a file with errors and a missing file, in this order
- **THEN** the file with errors comes first, then `clean: <path>` for the clean file; the missing file is not in the text, only in the data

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

### Requirement: Truncation
In each file section, errors SHALL be listed first and in full, up to 50. At most 10 warnings SHALL be listed per file. Info and hints (only with `all`) follow. At most 50 diagnostics SHALL be listed per file in total. The header counts SHALL cover all diagnostics.

When warnings are not listed, the section SHALL have one line `+N more warnings`, where N counts every warning not listed. This line has no hint on how to get more; it is an exception to the rule that every cut says how to get more. When errors are not listed because of the 50 cap, the section SHALL have a line `+N more errors`, where N counts them. When info or hints are not listed because of the 50 cap, the section SHALL have a line `+N more info and hints`. These lines have no hint either; like the warnings line, they are exceptions to the rule that every cut says how to get more.

#### Scenario: Many errors
- **WHEN** a file has 60 errors
- **THEN** 50 lines are printed, the header says `60 errors`, and the line `+10 more errors` follows, with no hint

#### Scenario: Many warnings
- **WHEN** a file has 2 errors and 148 warnings
- **THEN** the header says `2 errors, 148 warnings`, both errors and the first 10 warnings are listed, and the section ends with `+138 more warnings`

#### Scenario: Severity all keeps the warning cap
- **WHEN** `severity` is `all` and a file has 20 warnings and 3 hints
- **THEN** 10 warnings and 3 hints are listed, and the section has `+10 more warnings`

#### Scenario: Severity error
- **WHEN** `severity` is `error` and a file has 3 errors and 30 warnings
- **THEN** the header says `3 errors`, the 3 errors are listed, and there is no warnings line

### Requirement: Errors per file
A file that does not exist (whatever its extension: `file not found`), is not a file, or has no provider SHALL give a one-line `<path> — <reason>`, without failing the other files. These lines SHALL NOT be in the text when another file was answered; the data SHALL carry them (an importing server is not a failed file, it stays in the text). The result SHALL have `isError: true` only when every file failed, and its text is then the failed lines. The data SHALL also count the errors the text lists, so `groot check` prints the failed lines on stderr and exits 1 when at least one file failed (see shell-command "Output and exit codes").

#### Scenario: One missing file
- **WHEN** one of two files does not exist
- **THEN** the other file is still reported in the text, and the data carries `<path> — file not found` for the missing one
