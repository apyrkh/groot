## MODIFIED Requirements

### Requirement: Several matches
If the line has several matches and no `column` is given, the first SHALL be used and the note `(N more on line: cols A, B)` SHALL list the other columns, so the agent can ask again with `<file>:<line>:<col>`. There SHALL be no `occurrence` input: the column says the same with what the note prints.

#### Scenario: Two more matches
- **WHEN** the line holds the symbol three times and no column is given
- **THEN** the first is used and the note names the columns of the other two

#### Scenario: Occurrence picks one
- **WHEN** the column of the second match is given in place of the old `occurrence`
- **THEN** the second match is used and there is no "more on line" note
