## MODIFIED Requirements

### Requirement: CI on Bun and Node
CI SHALL run on pull requests and pushes to `main`. It SHALL run `bun run verify` on Bun, and the end-to-end tests and the core integration tests with Node as the runtime.

#### Scenario: Pull request
- **WHEN** a pull request is opened
- **THEN** the checks run on Bun, and the e2e and core integration tests run on a supported Node version
