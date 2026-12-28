# Spec Delta

## ADDED Requirements

### Requirement: Preparation before an open
An engine MAY prepare the server for a file before groot opens it: send requests, and open documents that are not on the disk ("documents beside"). Documents beside SHALL not count as open files, SHALL not be waited for, and SHALL be opened again after a restart of the server. After a switch to another engine only that engine's own SHALL be used.

#### Scenario: Restart
- **WHEN** a server with a document beside crashes and is started again
- **THEN** the document beside is opened again before the open files

#### Scenario: File that is already open
- **WHEN** a file is synced a second time
- **THEN** no document beside is sent again
