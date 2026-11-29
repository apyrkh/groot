## ADDED Requirements

### Requirement: Request progress is not loading
An engine MAY name the progress of a single request by its title (`EngineSetup.ignoreProgress`). Readiness SHALL ignore every message of such a progress token.

#### Scenario: Progress of a request
- **WHEN** a server begins an ignored progress after it was ready
- **THEN** it stays ready

#### Scenario: Other progress
- **WHEN** the engine names no progress
- **THEN** every progress counts, as before
