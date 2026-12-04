## ADDED Requirements

### Requirement: One-shot load budget and notes
The shell command serves one call and exits, so it SHALL load more per call than the MCP server: up to 100 projects per workspace-wide search, 100 files in the dependents step and 200 open documents per server (the MCP server keeps 16, 12 and 50). Anything beyond SHALL stay marked: a name search that left holders unloaded SHALL be cut (the list, never a write), and a rename or move that left users of the name unsearched SHALL refuse and write nothing. A note or an error of the shell SHALL NOT tell the agent to repeat the call or to retry; it SHALL say what was not covered and what the agent can do: search the named files as text, a longer query, `--dry-run` for the known edits, a change by hand, or a file or `file:line`. It SHALL name the shell flag `--dry-run`, not `dryRun=true`. MCP text SHALL keep its wording where a repeat call really loads more.

#### Scenario: A name used in 30 packages
- **WHEN** 30 packages import a function declared in one package, none has a root config, and `groot refs <name>` runs
- **THEN** the references are printed with exit code 0, and `groot rename <name> <new>` renames every importer

#### Scenario: More importing packages than the budget
- **WHEN** 106 packages import the function, and `groot rename <name> <new> <file>:<line>` runs
- **THEN** stderr is one line that starts `groot: rename not started, nothing written:` and says that a repeat does not get further, the exit code is 1, and no file changed; `groot rename <name> <new>` prints the cut list with exit code 2

#### Scenario: Dry run notes
- **WHEN** `groot rename <name> <new> <file>:<line> --dry-run` leaves files unsearched
- **THEN** the last note says that one groot run did not load these projects, that a repeat does not get further, and to search these files as text; it does not say `repeat the call`

#### Scenario: Symbols past the budget
- **WHEN** `groot symbols <name>` leaves projects unloaded
- **THEN** the note is `(searched <n> of <m> projects; one groot run loads no more: use a longer query, or rg for the rest)`
