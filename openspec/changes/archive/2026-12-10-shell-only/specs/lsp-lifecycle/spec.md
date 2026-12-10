## MODIFIED Requirements

### Requirement: Lazy start
No server SHALL start at process start or core creation. A server SHALL start on the first call that needs its key. Concurrent first calls for one key SHALL share one start.

#### Scenario: Nothing at init
- **WHEN** the core is created and no tool call needs a server
- **THEN** no child process is spawned

#### Scenario: Concurrent first calls
- **WHEN** two calls for the same key arrive before the server is up
- **THEN** exactly one child process is spawned
