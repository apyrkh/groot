## ADDED Requirements

### Requirement: Stray files of a language
When several languages have source files in the root, a workspace-wide search SHALL skip a language that has no project marker of its own while another language has one, so a few scripts of one language in a repo of another start no server. When no language has a marker, every language with files SHALL be searched.

#### Scenario: Script in another language's repo
- **WHEN** the root has a project of one language and a single file of a second language with no project marker
- **THEN** `lsp_workspace_symbol` starts no server for the second language

#### Scenario: Both have projects
- **WHEN** the second language gets a project marker too
- **THEN** both languages are searched
