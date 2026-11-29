## MODIFIED Requirements

### Requirement: Output format
The output SHALL list first, in the given order, every file that has something to report: a file with diagnostics of the chosen severity, a file that failed (see "Errors per file"), and a clean file whose result may be stale (it keeps its note). Each such file section SHALL start with `<path> — <counts>` where counts is `N error(s)` and/or `N warning(s)` (and `N info`, `N hint` for `all`), or `clean` for a stale clean file, and be followed by one line per listed diagnostic: `<S> <line>:<col>  <code> <message>`. `S` is `E`, `W`, `I` or `H`. Positions are 1-based. Diagnostics are ordered by severity, then position. Messages are one line. Paths are relative to the root. `severity` keeps its meaning: `error` lists errors, `warning` (default) errors and warnings, `all` also info and hints. A file with no diagnostics of the chosen severity is clean.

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
- **WHEN** a clean file's diagnostics may be stale
- **THEN** it keeps its own `<path> — clean` section with the stale note, and it is not in the clean line

### Requirement: Truncation
In each file section, errors SHALL be listed first and in full, up to 50. At most 10 warnings SHALL be listed per file. Info and hints (only with `all`) follow. At most 50 diagnostics SHALL be listed per file in total. The header counts SHALL cover all diagnostics.

When warnings are not listed, the section SHALL have one line `+N more warnings`, where N counts every warning not listed. This line has no hint on how to get more; it is the one exception to the rule that every cut says how to get more. When other diagnostics are not listed because of the 50 cap, the section SHALL have a line `+N more (cap 50 per file; <hint>)`, where N counts them and the hint says to narrow with `severity` or to fix the first ones.

#### Scenario: Many errors
- **WHEN** a file has 60 errors
- **THEN** 50 lines are printed, the header says `60 errors`, and a `+10 more` line follows

#### Scenario: Many warnings
- **WHEN** a file has 2 errors and 148 warnings
- **THEN** the header says `2 errors, 148 warnings`, both errors and the first 10 warnings are listed, and the section ends with `+138 more warnings`

#### Scenario: Severity all keeps the warning cap
- **WHEN** `severity` is `all` and a file has 20 warnings and 3 hints
- **THEN** 10 warnings and 3 hints are listed, and the section has `+10 more warnings`

#### Scenario: Severity error
- **WHEN** `severity` is `error` and a file has 3 errors and 30 warnings
- **THEN** the header says `3 errors`, the 3 errors are listed, and there is no warnings line
