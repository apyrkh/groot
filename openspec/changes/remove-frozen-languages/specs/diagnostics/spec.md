## MODIFIED Requirements

### Requirement: Errors per file
A file that does not exist (whatever its extension: `file not found`), is not a file, or has no provider SHALL give a one-line `<path> — <reason>`, without failing the other files. These lines SHALL NOT be in the text when another file was answered; the data SHALL carry them. The result SHALL have `isError: true` only when every file failed, and its text is then the failed lines. The data SHALL also count the errors the text lists, so `groot check` prints the failed lines on stderr and exits 1 when at least one file failed (see shell-command "Output and exit codes").

#### Scenario: One missing file
- **WHEN** one of two files does not exist
- **THEN** the other file is still reported in the text, and the data carries `<path> — file not found` for the missing one
