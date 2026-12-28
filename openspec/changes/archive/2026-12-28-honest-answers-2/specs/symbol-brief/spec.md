# Spec Delta

## ADDED Requirements

### Requirement: Same completeness as references
`brief` SHALL count the same references as `refs` for the same place, uses under another name included, and SHALL end with the same notes for an incomplete answer (see read-tools "Notes for an incomplete answer").

#### Scenario: Default export used in another package
- **WHEN** a default export is used in another package under another name
- **THEN** `groot brief <name>` counts these uses

#### Scenario: Projects not searched
- **WHEN** `groot refs <name> <place>` ends with `not searched:` lines
- **THEN** `groot brief <name> <place>` ends with the same lines
