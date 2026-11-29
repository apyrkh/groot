## ADDED Requirements

### Requirement: Routing guide on every channel
The server SHALL send the routing guide as `instructions` in the `initialize` result. It SHALL also list a prompt named `groot_guide` (`prompts/get` returns the guide as one user message) and a resource `groot://guide` (`resources/read` returns the guide as `text/markdown`). All channels SHALL return the same text, from one source in the code.

#### Scenario: Instructions on initialize
- **WHEN** a client sends `initialize`
- **THEN** the result has `instructions` equal to the guide, and the `prompts` and `resources` capabilities

#### Scenario: Prompt and resource
- **WHEN** a client lists and reads the prompt and the resource
- **THEN** both are listed by name and URI, and both return the guide text
