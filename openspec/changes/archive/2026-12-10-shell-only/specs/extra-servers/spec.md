## MODIFIED Requirements

### Requirement: Ready after initialize
An extra server SHALL count as ready as soon as `initialize` returns: no readiness wait, no warming note, and the status of a long-lived core shows it `ready`.

#### Scenario: First call
- **WHEN** the first `def` at a place starts the extra server
- **THEN** its answer comes without a wait for progress or diagnostics, and no `still loading` note is added for it

### Requirement: Long-lived and one-shot use
In a long-lived core (no front end runs one), an extra server SHALL stay up between calls like a language server and stop after the same idle time. In the shell, it SHALL be started by the call that asks it and stopped when the call ends.

#### Scenario: Leftover processes
- **WHEN** a shell call that asked an extra server ends
- **THEN** no process of the extra server is left
