## MODIFIED Requirements

### Requirement: Tool and input
The core SHALL offer the operation `symbol_brief` with the common position input of the read operations (`file`, `line` required; `symbol`, `column` optional) and an optional boolean `body` (default false), the same argument as on `lsp_definition`. An agent reaches it as `groot brief` (see shell-command).

#### Scenario: Schema
- **WHEN** a client lists tools
- **THEN** `symbol_brief` is not listed, and `groot brief <name> --body` for a name with one match gives the `symbol_brief` text with the body
