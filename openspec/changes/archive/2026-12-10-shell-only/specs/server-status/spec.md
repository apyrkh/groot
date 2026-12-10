## MODIFIED Requirements

### Requirement: Tool and input
groot SHALL have a status operation in its core (named `groot_status` inside the code), reached by the `groot status` command, with no arguments. A call SHALL NOT start a language server, SHALL NOT open or sync a document, and SHALL NOT reset any server's idle timer.

#### Scenario: No arguments
- **WHEN** `groot status` runs with an argument
- **THEN** the result is a usage error, and no server process is started

#### Scenario: Status does not count as use
- **WHEN** in a long-lived core a server has been idle for 9 minutes and the status operation runs
- **THEN** the server still shuts down at the 10-minute idle mark

### Requirement: Header line
In a long-lived core (not one-shot), the first line SHALL be `groot <version> · pid <pid> · <runtime> <runtime version>`, where the version is the package version, the pid is the groot process id, and the runtime is `bun` or `node`. No front end runs a long-lived core; the shell command uses the one-shot header ("One-shot header").

#### Scenario: Header on Node
- **WHEN** a long-lived core of groot 0.2.0 runs on Node 24.11.0 with pid 4121
- **THEN** the first line is `groot 0.2.0 · pid 4121 · node 24.11.0`
