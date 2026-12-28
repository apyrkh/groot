# Spec Delta

## ADDED Requirements

### Requirement: Input of brief
The core SHALL offer the operation `brief` with the common position input of the read operations (`file`, `line` required; `symbol`, `column` optional) and an optional boolean `body` (default false), the same argument as on `def`. An agent reaches it as `groot brief` (see shell-command).

#### Scenario: Body
- **WHEN** `groot brief <name> --body` runs for a name with one match
- **THEN** the answer is the text of the operation with the body

## REMOVED Requirements

### Requirement: Tool and input
**Reason**: It spoke of a client that lists tools.
**Migration**: See "Input of brief", which keeps the rest.
