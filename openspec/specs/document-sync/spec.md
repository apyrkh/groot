# document-sync Specification

## Purpose
Agents edit files outside groot, so the disk is the source of truth. Each file that a command asks for is read from the disk, and the server gets that text. The server starts after the edits of the agent and ends with the command.

## Requirements

### Requirement: Open on first use
A file that is not open SHALL be read and sent with `didOpen` (version 1). A BOM SHALL be removed from the text sent. Opening the same path twice SHALL send one `didOpen`.

#### Scenario: First call
- **WHEN** a call names a file that is not open
- **THEN** the server gets one `didOpen` with the disk text

### Requirement: Detect outside edits
Before every request, the target file and every open document SHALL be checked with `stat`. If `mtimeMs` or `size` changed, the file SHALL be re-read and a full-text `didChange` with `version+1` SHALL be sent. If the re-read text is the same, no `didChange` is sent. If `mtimeMs` is close to the time of the last read (coarse file systems), the file SHALL be re-read even when `mtimeMs` and `size` match. The target file SHALL be re-read on every call.

#### Scenario: Edit outside groot
- **WHEN** a file is changed on disk by another tool between two calls
- **THEN** the second call sends `didChange` with the new text and version 2

#### Scenario: Unchanged file
- **WHEN** nothing changed
- **THEN** no `didChange` is sent

#### Scenario: Same size, same tick
- **WHEN** a file is rewritten with different text of the same size right after it was read
- **THEN** the change is still found

#### Scenario: Old mtime kept
- **WHEN** the target file is rewritten with different text of the same size and its old mtime is restored
- **THEN** the change is still found

#### Scenario: Other open file changed
- **WHEN** a call targets file A and open file B changed on disk
- **THEN** B also gets `didChange`

### Requirement: Deleted files
If an open document no longer exists, `didClose` SHALL be sent and it SHALL be forgotten. If the target file does not exist or is not a file, the call SHALL fail with a clear one-line error.

#### Scenario: Target deleted
- **WHEN** the target file was deleted after it was opened
- **THEN** the server gets `didClose` and the call returns `file not found: <path>`, with the path as the call gave it

### Requirement: Open set cap
At most 50 documents SHALL be open per server. The least recently used one, never the target, SHALL be closed with `didClose` when a new one would exceed the cap.

#### Scenario: 51st file
- **WHEN** a 51st file is synced
- **THEN** the least recently used document gets `didClose`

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
