## ADDED Requirements

### Requirement: Tool schema budget
The `tools/list` result (every tool's name, description and input schema, as JSON) SHALL be at most 1,800 tokens, counted with the o200k_base tokenizer as a proxy. Tool and argument descriptions SHALL be short: what the tool returns and what to pass, with no repeated text that the schema already shows (types, defaults, limits).

#### Scenario: Budget test
- **WHEN** the tests run
- **THEN** a test builds the `tools/list` result from the core's tool table, counts its tokens, and fails above 1,800

#### Scenario: New tool over budget
- **WHEN** a tool is added and the total goes above 1,800 tokens
- **THEN** `bun run check` fails
