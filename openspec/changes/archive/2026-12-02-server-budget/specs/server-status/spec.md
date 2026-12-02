## ADDED Requirements

### Requirement: Stopped servers
groot SHALL remember the last 5 servers it stopped because of the idle time or the server budget, with the time and the reason. A server stopped by dispose, or a failed server that was replaced, SHALL NOT be remembered. When a server for the same root and language starts again, its record SHALL be removed.

`groot_status` SHALL list them after the running servers, newest first, one line each:

`<language>  <root>  <engine> · stopped <age> ago (<reason>)`

- `age`: `<N>s` below one minute, `<N>m` below one hour, else `<N>h`.
- `reason`: `idle`, `memory budget <size>, GROOT_MEMORY_MB` (size as in the RSS column), or `server cap <N>, GROOT_MAX_SERVERS`.

#### Scenario: Evicted for memory
- **WHEN** the `ts` server of `/Users/me/wt-a` (engine `typescript-language-server`) was stopped 3 minutes ago by a 4.5 GB budget
- **THEN** the status has the line `ts  ~/wt-a  typescript-language-server · stopped 3m ago (memory budget 4.5 GB, GROOT_MEMORY_MB)`

#### Scenario: Idle stop
- **WHEN** a server was stopped for idle time 40 seconds ago
- **THEN** its line ends with `stopped 40s ago (idle)`

#### Scenario: Started again
- **WHEN** a stopped root gets a call and its server starts again
- **THEN** its stopped line is gone and its running line is shown

#### Scenario: Only the last five
- **WHEN** 7 servers were stopped
- **THEN** only the 5 most recent stops are listed

## MODIFIED Requirements

### Requirement: No server line
When no server is known to the registry, the first line after the header SHALL be `no language servers running (one starts on the first call for a file)`. Stopped-server lines, if any, SHALL follow it.

#### Scenario: Fresh process
- **WHEN** `groot_status` is the first call of a session
- **THEN** the output is the header and the no-server line, and no server process is started

#### Scenario: All servers stopped
- **WHEN** the only server was stopped for idle time 12 minutes ago
- **THEN** the output is the header, the no-server line, and one stopped line ending with `stopped 12m ago (idle)`

### Requirement: Plain text locked by golden tests
The output SHALL come from a pure formatter and SHALL be plain text, never raw LSP JSON. Golden tests SHALL lock the shapes: no server, one ready server, a warming server, a starting server, a busy server, an unknown RSS, two roots, a stopped server for each reason, and a stopped server with no running server.

#### Scenario: Golden test
- **WHEN** the formatter gets a fixed status snapshot
- **THEN** its output matches the stored golden file byte for byte
