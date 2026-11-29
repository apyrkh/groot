## ADDED Requirements

### Requirement: Workspace servers without a file
The tool context SHALL offer `workspaces()` for tools that have no file. For each provider that has source files under the root (one walk of the root, bounded like the dependents scan) it SHALL start or reuse the server of the root, open the files the warm-up needs (see `workspace-symbol`), wait for readiness and return the handle, the provider, the warm-up result and a warming time when readiness hit its cap. A provider that fails to start SHALL be skipped with a log line while another succeeded; if none succeeded, the error SHALL be thrown. The servers SHALL be released at the end of the call like those of `server(file)`.

#### Scenario: One language
- **WHEN** the root has only TypeScript files
- **THEN** the call returns one server, ready, with the warm-up done

#### Scenario: No files
- **WHEN** no provider has a source file under the root
- **THEN** the call returns an empty list and starts no server
