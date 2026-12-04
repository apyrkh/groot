# position-resolution Specification

## Purpose
Turn the loose input `file + line + symbol [+ column]` into one exact LSP position, using the synced document text. This is the A2 resolution rules.

## Requirements

### Requirement: Read the synced text
Resolution SHALL use the document text that was synced to the server for this call, never a separate disk read.

#### Scenario: File edited outside groot
- **WHEN** a file changed on disk after the server opened it, and a call names a symbol that only exists in the new text
- **THEN** the call syncs first and resolves the symbol in the new text

### Requirement: Symbol search on the line
`symbol` SHALL be matched on the given 1-based line as a whole identifier: the characters before and after the match SHALL NOT be identifier characters (Unicode letters, digits, `_`, `$`). Boundaries SHALL be checked only on a side where the symbol itself has an identifier character.

#### Scenario: Whole word only
- **WHEN** the line is `const fooBar = foo(1)` and the symbol is `foo`
- **THEN** the match is the second `foo`, not the start of `fooBar`

### Requirement: Drifted lines
If the symbol is not on the given line, the search SHALL continue on lines at distance 1, 2 and 3, nearest first, and for equal distance the later line first. A match on another line SHALL add the note `(resolved at line N)`.

#### Scenario: Lines inserted above
- **WHEN** the symbol is on line 44 and the call says line 42
- **THEN** the position is on line 44 and the note is `(resolved at line 44)`

#### Scenario: Too far away
- **WHEN** the symbol is 4 lines from the given line
- **THEN** the result is an error

### Requirement: Several matches
If the line has several matches and no `column` is given, the first SHALL be used and the note `(N more on line: cols A, B)` SHALL list the other columns, so the agent can ask again with `<file>:<line>:<col>`. There SHALL be no `occurrence` input: the column says the same with what the note prints.

#### Scenario: Two more matches
- **WHEN** the line holds the symbol three times and no column is given
- **THEN** the first is used and the note names the columns of the other two

#### Scenario: Occurrence picks one
- **WHEN** the column of the second match is given in place of the old `occurrence`
- **THEN** the second match is used and there is no "more on line" note

### Requirement: Column wins
If `column` (1-based, in UTF-16 code units) is given, the position SHALL be that column on the given line and no symbol search SHALL happen. A column beyond the end of the line plus one SHALL be an error.

#### Scenario: Column given
- **WHEN** `column` is 9 and the symbol is also given
- **THEN** the position is column 9 and the symbol is ignored

### Requirement: Not found and range errors
If nothing is found, the error SHALL be one or two lines and SHALL include the text of the given line (trimmed, cut at 120 characters), so the agent can fix the call in one turn. A line outside the file SHALL give an error with the line count.

#### Scenario: Not found
- **WHEN** the symbol is within no line in the ±3 window
- **THEN** the error names the symbol, the line number and the line text

#### Scenario: Line out of range
- **WHEN** the file has 10 lines and `line` is 50
- **THEN** the error says the file has 10 lines

### Requirement: LSP coordinates
The result SHALL carry a 0-based line and a UTF-16 character offset. Lines SHALL split on `\n`, `\r\n` and `\r`, and the line text SHALL not include the terminator. A leading BOM SHALL not count in any offset.

#### Scenario: Non-ASCII line
- **WHEN** the line is `const naïve = "日本語"; foo()` and the symbol is `foo`
- **THEN** the offset counts UTF-16 units, so an emoji before the symbol adds 2

#### Scenario: CRLF file
- **WHEN** the file uses `\r\n` and the symbol is on line 3
- **THEN** the line is 0-based 2 and the offset does not include `\r`
