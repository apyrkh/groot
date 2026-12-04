## REMOVED Requirements

### Requirement: Initialize handshake
**Reason**: Replaced by the same requirement without code action capabilities (`lsp_fix_imports` is removed). A scenario cannot be dropped from a MODIFIED block, so it is removed and added again under a new name.
**Migration**: See "Initialize handshake and capabilities".

## ADDED Requirements

### Requirement: Initialize handshake and capabilities
Start SHALL send `initialize` with the root as `rootUri` and the only workspace folder, the provider's `initializationOptions`, and client capabilities that include `window.workDoneProgress`, UTF-16 positions, `workspace.fileOperations` with `willRename` and `didRename` (no dynamic registration). Then it SHALL send `initialized`. Server capabilities SHALL be parsed into plain values, accepting both number and object forms where LSP allows both; this includes whether the server declared `workspace.fileOperations.willRename` and `didRename`. Server-to-client requests (`window/workDoneProgress/create`, `workspace/configuration`, `client/registerCapability`, `workspace/workspaceFolders`) SHALL get valid answers; unknown ones SHALL get a "method not found" error.

#### Scenario: Object-form sync capability
- **WHEN** the server returns `textDocumentSync` as an object
- **THEN** the parsed sync kind is read from its `change` field and start succeeds

#### Scenario: Configuration request
- **WHEN** the server sends `workspace/configuration`
- **THEN** groot answers with the engine's settings for each requested section and file (`scopeUri`), in order

#### Scenario: Formatting options of a file (ts-ls)
- **WHEN** ts-ls asks for the section `formattingOptions` with the `scopeUri` of a file indented with 2 spaces
- **THEN** groot answers `tabSize: 2, insertSpaces: true`

#### Scenario: File operations
- **WHEN** the server declares `workspace.fileOperations.willRename` with filters
- **THEN** the parsed capabilities say `willRename` is supported, and `didRename` is not unless the server declared it
