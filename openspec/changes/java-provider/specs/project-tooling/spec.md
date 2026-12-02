## MODIFIED Requirements

### Requirement: CI on Bun and Node
CI SHALL run on pull requests and pushes to `main`. It SHALL run `bun run verify` on Bun, and the end-to-end tests and the core integration tests with Node as the runtime. A separate job SHALL run the Java tests with a JDK 21, a pinned jdtls release and `GROOT_TEST_JAVA=1`, with the Maven cache kept between runs.

#### Scenario: Pull request
- **WHEN** a pull request is opened
- **THEN** the checks run on Bun, the e2e and core integration tests run on a supported Node version, and the Java tests run with jdtls
