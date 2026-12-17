# Spec Delta

## MODIFIED Requirements

### Requirement: Input
`lsp_diagnostics` SHALL take `files` (array of 1 or more paths, with no upper limit, absolute or relative to the workspace root) and `severity` (`error`, `warning` or `all`; default `warning`, meaning errors and warnings). Duplicate paths SHALL be reported once.

#### Scenario: Default severity
- **WHEN** `severity` is omitted
- **THEN** errors and warnings are listed and info and hints are not

#### Scenario: Too many files
- **WHEN** `files` has 21 entries
- **THEN** all 21 are checked (there is no upper limit); it is not an input error

#### Scenario: No files
- **WHEN** `files` is empty
- **THEN** the result is an input error

#### Scenario: Many files
- **WHEN** `files` has 300 entries, more than the open-file limit of the server
- **THEN** every file is checked, and each file's answer is for its content on disk; no file is reported from a document closed before its check

## ADDED Requirements

### Requirement: Importers note
An answer that is not all failures SHALL end with the note `(files that import these were not checked: after a change of an export, run the project's type check)`, so a `clean` answer never reads as a check of the whole project.

#### Scenario: Clean file
- **WHEN** `src/a.ts` is clean
- **THEN** the answer is `clean: src/a.ts`, then the note

#### Scenario: All files failed
- **WHEN** every asked file is not found
- **THEN** the answer has no note
