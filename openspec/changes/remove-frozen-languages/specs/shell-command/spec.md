## MODIFIED Requirements

### Requirement: One-shot load budget and notes
The shell command serves one call and exits, so it SHALL load more per call than the MCP server: up to 100 projects per workspace-wide search, 100 files in the dependents step and 200 open documents per server (the MCP server keeps 16, 12 and 50, because what it loads stays in memory for the session). Anything beyond SHALL stay marked: a name search that left holders unloaded SHALL be cut (the list, never a write), and a rename or move that left users of the name unsearched SHALL refuse and write nothing. A note or an error of a one-shot process SHALL NOT tell the agent to repeat the command; it SHALL say what was not covered and what the agent can do: search the named files as text, a longer query, `--dry-run` for the known edits, a change by hand, or a place. It SHALL NOT point to the other transport. A wait that a one-shot process cannot make up for later SHALL be longer than in the MCP server: `groot check` SHALL wait up to 30 s for the type check of a file (the MCP server: 5 s).

#### Scenario: A name used in 30 packages
- **WHEN** 30 packages import a function declared in one package, none has a root config, and `groot refs <name>` runs
- **THEN** the references are printed with exit code 0, and `groot rename <name> <new>` renames every importer

#### Scenario: More importing packages than the budget
- **WHEN** 106 packages import the function, and `groot rename <name> <new> <file>:<line>` runs
- **THEN** stderr is one line, `groot: rename not started, nothing written: <N> files use "<name>" in projects that are not loaded: <files>. Use --dry-run for the edits known now and change the rest by hand`, the exit code is 1, and no file changed; `groot rename <name> <new>` prints the cut list with exit code 2

#### Scenario: Dry run notes
- **WHEN** `groot rename <name> <new> <file>:<line> --dry-run` leaves files unsearched
- **THEN** the last note is `(search these files as text)`, with the count of files not shown when there are more than 5

#### Scenario: Symbols past the budget
- **WHEN** `groot symbols <name>` leaves projects unloaded
- **THEN** the note is `(searched <n> of <m> projects; use a longer query, or rg for the rest)`

#### Scenario: No repeat advice in a one-shot process
- **WHEN** the tests run
- **THEN** a test renders every note and refusal in the one-shot form and fails when one holds `repeat` or `retry`
