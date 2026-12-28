# Spec Delta

## MODIFIED Requirements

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
