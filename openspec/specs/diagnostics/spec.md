# diagnostics Specification

## Purpose
`lsp_diagnostics`: errors and warnings for given files, always for the current disk content.

## Requirements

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
`lsp_diagnostics` SHALL sync every requested file with the disk first and SHALL return only diagnostics the server computed for the synced document version or a newer one. A cached result for an older version SHALL never be returned as current. The tool SHALL ask the server directly when it can (standard pull diagnostics, or the engine's own query); otherwise it SHALL wait for the push for that version, then for a quiet period, with a cap of 30 seconds. An edit made before the command SHALL show in its result, also in a file that a requested file depends on.

#### Scenario: Edit on disk
- **WHEN** a file is edited on disk to add a type error and `lsp_diagnostics` is called
- **THEN** the result lists the new error

#### Scenario: Fix on disk
- **WHEN** a file with an error is fixed on disk and `lsp_diagnostics` is called
- **THEN** the result says `clean`

#### Scenario: Dependency edited on disk
- **WHEN** a file imported by the asked file is edited on disk so that the asked file no longer compiles, and `groot check` runs on the asked file
- **THEN** the result lists the new error

#### Scenario: Dependency groot never opened
- **WHEN** a file that groot never opened, imported by a requested file, is edited on disk just before the command, in a root of any size
- **THEN** the result lists the new error, after one check, with no wait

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
A file that does not exist (whatever its extension: `file not found`), is not a file, or has no provider SHALL give a one-line `<path> — <reason>`, without failing the other files. These lines SHALL NOT be in the text when another file was answered; the data SHALL carry them. The result SHALL have `isError: true` only when every file failed, and its text is then the failed lines. The data SHALL also count the errors the text lists, so `groot check` prints the failed lines on stderr and exits 1 when at least one file failed (see shell-command "Output and exit codes").

#### Scenario: One missing file
- **WHEN** one of two files does not exist
- **THEN** the other file is still reported in the text, and the data carries `<path> — file not found` for the missing one

### Requirement: Test files owned by a test config
A TypeScript or JavaScript file is owned by a test config when the `tsconfig.json` of its nearest folder that has one does not own it (also through its `references`), and a sibling config in that folder whose name marks tests (such as `tsconfig.test.json`, `tsconfig.spec.json`, `tsconfig.vitest.json`), not linked by `references` or `extends` of that `tsconfig.json`, includes it through its own `include` or `files`. A nearer `jsconfig.json` is the file's project: then no test config owns it. Such a file SHALL be checked with that config's options and files, never with a config or an inferred project that leaves it out:
- With typescript-language-server, groot SHALL read the test config through the project's own TypeScript (`tsc -p <config> --showConfig`) and have the server check the file in a project of that config. No file SHALL be written for this.
- Relative paths in the config's options SHALL be read from the config's folder.
- When the project's TypeScript reads the config and its files do not hold the file, the file is not the config's: it SHALL be checked as before.
- When the server cannot do that (tsgo, or the read or the request failed), the file SHALL get no diagnostics. Its section SHALL be `<path> — not checked`, then `(it belongs to <config>, which <server> cannot load; run the project's own check for that config)`; after a failed read, `which groot could not load` instead of `which <server> cannot load`. `<config>` is the config's path as other paths are printed.
- A `not checked` file SHALL not be in the `clean:` line and SHALL give neither exit code 1 nor 3 by itself.
Every other file SHALL be checked as before.

#### Scenario: Test file with its own types
- **WHEN** `tsconfig.json` sets `types: []` and excludes `test`, `tsconfig.test.json` extends it, adds the types of a test runner and includes `test`, and `groot check test/a.test.ts` runs on a workspace below TypeScript 7
- **THEN** stdout is `clean: test/a.test.ts` and the exit code is 0 (today: `TS2304` for the runner's global, `TS2307` for an import through the test config's `paths`, and `TS7006`)

#### Scenario: Real error in a test file
- **WHEN** the same test file also assigns a string to a `number` constant
- **THEN** the answer lists that one `TS2322` error and nothing else, and the exit code is 3

#### Scenario: Paths of the test config
- **WHEN** `tsconfig.test.json` maps `#lib/*` to `./src/*` in `paths` and the test file imports `#lib/lib`
- **THEN** the import is resolved and not reported

#### Scenario: tsgo on a TypeScript 7 workspace
- **WHEN** the workspace has TypeScript 7, so tsgo answers diagnostics, and `groot check test/a.test.ts` runs
- **THEN** stdout is `test/a.test.ts — not checked` and the line `(it belongs to tsconfig.test.json, which tsgo cannot load; run the project's own check for that config)`, and the exit code is 0

#### Scenario: Test config below the root
- **WHEN** the same package is a folder below the workspace root, and its `tsconfig.test.json` finds the runner types through `typeRoots: ["./types"]`
- **THEN** stdout is `clean: test/a.test.ts`

#### Scenario: A test config that names no files of its own
- **WHEN** `tsconfig.jest.json` only extends `tsconfig.json`, and `groot check scripts/build.ts` runs on a file that `tsconfig.json` leaves out
- **THEN** the file is checked as before, with no `not checked` section

#### Scenario: Source file next to it
- **WHEN** `groot check src/lib.ts test/a.test.ts` runs and `src/lib.ts` is owned by `tsconfig.json`
- **THEN** `src/lib.ts` is checked with `tsconfig.json` as before

### Requirement: Importers note
An answer that is not all failures SHALL end with the note `(files that import these were not checked: after a change of an export, run the project's type check)`, so a `clean` answer never reads as a check of the whole project.

#### Scenario: Clean file
- **WHEN** `src/a.ts` is clean
- **THEN** the answer is `clean: src/a.ts`, then the note

#### Scenario: All files failed
- **WHEN** every asked file is not found
- **THEN** the answer has no note
