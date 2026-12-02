## ADDED Requirements

### Requirement: Server budget
groot SHALL have two limits per process: a server cap (`GROOT_MAX_SERVERS`, default 8) and a memory budget (`GROOT_MEMORY_MB`, default a quarter of the machine's physical memory). `0` SHALL turn a limit off. A value that is not a whole number of 0 or more SHALL log a warning and use the default.

Each time a new server has started (its start succeeded), groot SHALL stop other servers, least recently used first, while the number of servers (the new one counted, a crashed server not counted) is above the cap, or while the process-tree RSS of the other running servers, summed, is above the budget. The check SHALL NOT delay or refuse the call that starts the new server.

A server SHALL NOT be stopped by this check when it is the new server, when it is still starting, when a call is using it, when its last use was less than 2 minutes ago, or when it is importing (its ready signal has not come). When no server can be stopped, the new server SHALL still start, and the limit is exceeded until a later check.

When the RSS cannot be measured (Windows, or `ps` fails), the memory budget SHALL be skipped for that check; the server cap SHALL still apply.

A server stopped by this check SHALL be shut down like an idle server. The next call that needs it SHALL start it again and answer as on a first start (readiness wait, warming note, or the importing answer).

#### Scenario: Server cap
- **WHEN** the cap is 2, servers for roots `/a` (last used 5 minutes ago) and `/b` (3 minutes ago) run with no call, and a call starts a server for `/c`
- **THEN** the `/a` server gets `shutdown` and `exit`, `/b` and `/c` keep running, and the `/c` call answers normally

#### Scenario: Memory budget
- **WHEN** the budget is 2 GB, servers for `/a` (1.5 GB, last used 6 minutes ago) and `/b` (1.0 GB, 3 minutes ago) run with no call, and a call starts a server for `/c`
- **THEN** only the `/a` server is stopped, because the remaining 1.0 GB is within the budget

#### Scenario: Recently used server is kept
- **WHEN** the cap is 1, the `/a` server was last used 30 seconds ago, and a call starts a server for `/b`
- **THEN** the `/a` server keeps running, both servers run, and the `/b` call answers normally

#### Scenario: Busy or importing server is kept
- **WHEN** the cap is 1 and the only other server has a call in flight, or has not sent its ready signal
- **THEN** it keeps running and the new server starts

#### Scenario: Limits off
- **WHEN** `GROOT_MAX_SERVERS=0` and `GROOT_MEMORY_MB=0`
- **THEN** no server is stopped by the check, as before this change

#### Scenario: Invalid value
- **WHEN** `GROOT_MEMORY_MB=lots`
- **THEN** a warning is logged and the default budget is used

#### Scenario: RSS not available
- **WHEN** the RSS cannot be measured and the cap is not reached
- **THEN** no server is stopped

#### Scenario: Failed start
- **WHEN** the cap is 1, the `/a` server is idle for 5 minutes, and the start of a server for `/b` fails
- **THEN** the `/a` server keeps running and nothing is recorded as stopped

#### Scenario: Call to a stopped root
- **WHEN** the `/a` server was stopped by the check and a call for a file in `/a` comes later
- **THEN** a new server process starts for `/a`, the call waits for readiness as on a first start, and its answer has the normal shape
