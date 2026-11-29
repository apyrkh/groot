## MODIFIED Requirements

### Requirement: Truncation
In each file section, errors SHALL be listed first and in full, up to 50. At most 10 warnings SHALL be listed per file. Info and hints (only with `all`) follow. At most 50 diagnostics SHALL be listed per file in total. The header counts SHALL cover all diagnostics.

When warnings are not listed, the section SHALL have one line `+N more warnings`, where N counts every warning not listed. This line has no hint on how to get more; it is an exception to the rule that every cut says how to get more. When errors are not listed because of the 50 cap, the section SHALL have a line `+N more errors`, where N counts them. When info or hints are not listed because of the 50 cap, the section SHALL have a line `+N more info and hints`. These lines have no hint either; like the warnings line, they are exceptions to the rule that every cut says how to get more.

#### Scenario: Many errors
- **WHEN** a file has 60 errors
- **THEN** 50 lines are printed, the header says `60 errors`, and the line `+10 more errors` follows, with no hint

#### Scenario: Many warnings
- **WHEN** a file has 2 errors and 148 warnings
- **THEN** the header says `2 errors, 148 warnings`, both errors and the first 10 warnings are listed, and the section ends with `+138 more warnings`

#### Scenario: Severity all keeps the warning cap
- **WHEN** `severity` is `all` and a file has 20 warnings and 3 hints
- **THEN** 10 warnings and 3 hints are listed, and the section has `+10 more warnings`

#### Scenario: Severity error
- **WHEN** `severity` is `error` and a file has 3 errors and 30 warnings
- **THEN** the header says `3 errors`, the 3 errors are listed, and there is no warnings line
