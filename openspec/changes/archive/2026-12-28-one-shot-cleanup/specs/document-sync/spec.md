# Spec Delta

## ADDED Requirements

### Requirement: Limit of open documents
At most 200 documents SHALL be open per server. The least recently used one, never the target, SHALL be closed with `didClose` when a new one would exceed the cap.

#### Scenario: 201st file
- **WHEN** a 201st file is synced
- **THEN** the least recently used document gets `didClose`

### Requirement: The asked file is read again
Each time a command asks for a file, the file SHALL be read from disk. When its text is not the one the server has, a full-text `didChange` with `version+1` SHALL be sent; when it is the same, nothing SHALL be sent. Other open documents SHALL NOT be checked.

#### Scenario: Unchanged file
- **WHEN** two names of one command use the same file and nothing changed
- **THEN** one `didOpen` and no `didChange` is sent

#### Scenario: Asked file changed
- **WHEN** a file is rewritten with other text of the same size and its old mtime between two uses
- **THEN** the second use sends `didChange` with the new text and version 2

#### Scenario: Cost of many files
- **WHEN** a rename opens 200 files
- **THEN** opening a file checks no other file on disk

## MODIFIED Requirements

### Requirement: Deleted files
If the target file does not exist or is not a file, the call SHALL fail with a clear one-line error. If it was open, `didClose` SHALL be sent and it SHALL be forgotten.

#### Scenario: Target deleted
- **WHEN** the target file was deleted after it was opened
- **THEN** the server gets `didClose` and the call returns `file not found: <path>`, with the path as the call gave it

## REMOVED Requirements

### Requirement: Detect outside edits
**Reason**: It checked every open document on the disk before every request, for a server that lived through edits. A server now starts after the edit. With 200 open documents the checks were most of the time of a large `rename`.
**Migration**: See "The asked file is read again". A file that changes while a rename is planned is still caught before the write (rename "Pre-write guard").

### Requirement: Open set cap
**Reason**: The number was that of a long-lived process: 50. A command keeps 200.
**Migration**: See "Limit of open documents", which keeps the rest.
