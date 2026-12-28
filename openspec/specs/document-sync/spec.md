# document-sync Specification

## Purpose
Agents edit files outside groot, so the disk is the source of truth. Each file that a command asks for is read from the disk, and the server gets that text. The server starts after the edits of the agent and ends with the command.

## Requirements

### Requirement: Open on first use
A file that is not open SHALL be read and sent with `didOpen` (version 1). A BOM SHALL be removed from the text sent. Opening the same path twice SHALL send one `didOpen`.

#### Scenario: First call
- **WHEN** a call names a file that is not open
- **THEN** the server gets one `didOpen` with the disk text

### Requirement: Deleted files
If the target file does not exist or is not a file, the call SHALL fail with a clear one-line error. If it was open, `didClose` SHALL be sent and it SHALL be forgotten.

#### Scenario: Target deleted
- **WHEN** the target file was deleted after it was opened
- **THEN** the server gets `didClose` and the call returns `file not found: <path>`, with the path as the call gave it

### Requirement: Atomic sync step
Sync steps of one server SHALL run one at a time. Concurrent calls SHALL never see half-synced state. Queries after the sync MAY run in parallel.

#### Scenario: Two calls at once
- **WHEN** two calls sync the same changed file at the same time
- **THEN** exactly one `didChange` is sent

### Requirement: Restart keeps documents
After a server restart, the tracked documents SHALL be re-opened with their current text and version.

#### Scenario: Restart after sync
- **WHEN** a server restarts after a document was changed to version 2
- **THEN** the new process gets `didOpen` with the latest text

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
