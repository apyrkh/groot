# Spec Delta

## ADDED Requirements

### Requirement: Exports without ranges
When the language server gives no ranges for a possible export statement, the outline SHALL end with the note `(exports may be missing, see lines <a>, <b>: the language server gave no ranges for them)`, at most 10 lines and `…`. The exports view SHALL NOT say `no exports` for such a file: without any other export its header is `<file> — exports not read`, and with several files it keeps its section.

#### Scenario: Server without ranges
- **WHEN** a file has `export const a = 1` on line 1 and the server fails on the range request
- **THEN** `groot outline <file> --exports` prints `<file> — exports not read` and the note with line 1

#### Scenario: No export in the text
- **WHEN** a file has no word `export`
- **THEN** no range request is sent, and the answer is `<file> — no exports`
