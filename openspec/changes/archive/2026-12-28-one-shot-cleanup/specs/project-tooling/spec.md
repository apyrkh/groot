# Spec Delta

## ADDED Requirements

### Requirement: Runtime APIs only in the adapter
`Bun.*` and `node:*` APIs SHALL be used only inside the runtime adapter. The adapter SHALL pick Bun or Node at startup and SHALL report the runtime and its version.

#### Scenario: Runtime detected
- **WHEN** `groot status` runs under Bun or Node
- **THEN** its header names the matching runtime and its version

## REMOVED Requirements

### Requirement: Runtime adapter
**Reason**: The memory numbers had two readers, the memory budget and the list of running servers. Both are gone.
**Migration**: See "Runtime APIs only in the adapter", which keeps the rest.
