# file-writes Specification

## Purpose

The rules for every command that writes to the user's files (`rename` and `mv` without `--dry-run`): one write at a time, and no half-written tree after an interrupt.

## Requirements

### Requirement: One write at a time
At most one `groot rename` or `groot mv` SHALL work in a workspace root at a time, from before it looks up the name until its files are written. A second one SHALL wait up to 30 s for the first, then start. After 30 s it SHALL stop with exit code 1, write nothing, and name the process it waited for. A dry run SHALL NOT wait and SHALL NOT make others wait. Each linked git worktree is its own root.

#### Scenario: Two renames of one symbol
- **WHEN** `groot rename alpha beta` and `groot rename alpha gamma` start together, 20 times on a fresh copy
- **THEN** every time all files hold one same name, one command says `(applied)`, and the other says `no symbol named "alpha"`

#### Scenario: Two renames of two symbols
- **WHEN** two renames of different symbols used in the same files start together
- **THEN** both are applied, and every file holds both new names

#### Scenario: The first one does not end
- **WHEN** another live groot process holds the root for more than 30 s
- **THEN** stderr is `groot: rename not started, nothing written: another groot rename or mv is running here (process <pid>); run the command again when it has ended`, and the exit code is 1

### Requirement: The lock does not show in git
The mark that a write is running SHALL NOT appear in `git status`, and SHALL be gone when the command ends. When it cannot be created (a read-only git folder), the command SHALL go on and add the note `(no lock: <reason>; do not run another groot rename or mv here at the same time)`.

#### Scenario: Clean status
- **WHEN** a rename runs in a git repository and in a linked worktree
- **THEN** `git status --porcelain` during and after the run lists only the renamed files and their temp files

#### Scenario: Read-only git folder
- **WHEN** the git folder cannot be written and `groot rename a b` runs
- **THEN** the rename is applied and the answer has the `(no lock: ...)` note

### Requirement: Interrupt before the write
When SIGINT, SIGTERM or SIGHUP comes before the first file is written, `rename` and `mv` SHALL stop with nothing written, remove the folders they made, and end with exit code 128 plus the signal number. stderr SHALL say `groot: rename interrupted, nothing written` (`move` for `mv`).

#### Scenario: Interrupt while the server works
- **WHEN** SIGINT comes while the language server computes the edit
- **THEN** no file changed, no temp file, new folder or lock is left, and the exit code is 130

### Requirement: Interrupt during the write
When SIGINT, SIGTERM or SIGHUP comes during the write, `rename` and `mv` SHALL write all files, print the answer with the note `(interrupted during the write; the rename was applied)` (`the move` for `mv`), and end with exit code 128 plus the signal number. After such a signal they SHALL NOT start other work.

#### Scenario: Interrupted rename of many files
- **WHEN** a rename of 2,001 files gets SIGINT, SIGTERM or SIGHUP after the first file changed
- **THEN** all 2,001 files hold the new name, no temp file or lock is left, and the exit code is 130, 143 or 129

#### Scenario: Closed terminal
- **WHEN** the terminal closes during the write, so that the answer cannot be printed
- **THEN** all files are written, and no temp file or lock is left

### Requirement: Leftovers of a killed write
A lock whose process is gone, or that is older than 10 minutes, SHALL NOT block the next command. When that process was killed during its write, the next `rename` or `mv` SHALL remove its temp files and say so, also when the command itself fails. A process that ended but that its parent has not collected (a zombie, on Linux) is gone.

#### Scenario: Killed while planning
- **WHEN** a rename was killed with SIGKILL before its write and the next rename runs
- **THEN** the next one is applied at once, with no note

#### Scenario: Killed during the write
- **WHEN** a rename of `widget` was killed with SIGKILL during its write, and `groot rename widget gizmo` runs next
- **THEN** no temp file is left, and the note `(an earlier groot rename was killed during its write: <n> temp files removed; some of its files may be changed and some not, check git diff)` is printed, on stderr when the answer is the error `no symbol named "widget"`

### Requirement: The lock file is not trusted
The cleanup SHALL delete only files with a temp name of groot that holds the process id of the lock, in a folder whose real path is inside the root.

#### Scenario: Lock file with other paths
- **WHEN** the lock of a dead process names a file outside the root, one behind a link that leads outside, a source file, and a temp file of another process
- **THEN** none of them is deleted
