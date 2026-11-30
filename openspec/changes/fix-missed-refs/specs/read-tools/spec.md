## MODIFIED Requirements

### Requirement: Dependents before references
`lsp_references` SHALL open one file per dependent project (see lifecycle) and wait for readiness before it queries. It SHALL repeat the query until two answers have the same count (at most 3 extra tries) when files were opened or the first answer was empty. When the first readiness wait hit its cap, or there is no identifier at the position, it SHALL skip this step and not wait again. Groups with a project config SHALL be picked before isolated files (see ts-provider and py-provider). Open isolated files that use the name SHALL be touched before new files open, and new files SHALL open only while they and those files fit the open-file limit minus 2 (room for the call's own files), so no needed document is closed. When files that use the name lie in projects that are not loaded after the step (cut by the 12-file cap or the open-file limit), the answer SHALL end with `not searched: <file> — N mentions` lines (at most 5, one per unloaded project; comments and strings count, so the word is "mentions") and one line with the rest count and the way on: repeat the call, with the number of calls it takes (12 files per call), or, when the files that must stay open cannot all fit at once (the open isolated files that use the name plus one per unloaded group, more than the open-file limit minus 2), a text search of those files. Files that the provider marks as excluded by config (see py-provider) are never opened; when they use the name, the answer SHALL end with `not searched (excluded by config): <file> — N mentions` lines (at most 5, after any `not searched:` lines) and, when there are more, one `(+K more excluded by config)` line. These lines SHALL NOT ask for a repeat call or a text search, and they SHALL NOT count in the repeat-call number. Files that mention the name and have no result in loaded projects are not listed: on medium repos they are mostly comments or other symbols with the same name (measured on hono: 2 to 41 such files per query, all false alarms).

#### Scenario: Monorepo
- **WHEN** references are asked for a symbol of `core` on a cold server
- **THEN** the uses in `app-a`, `app-b` and the `app-b` test file are all returned

#### Scenario: Python tests outside the config include
- **WHEN** references are asked for a class of `src/pkg` on a Python root whose config `include` leaves `tests/` out, and 2 test files use the class
- **THEN** the uses in both test files are returned, with no `not searched` line

#### Scenario: Excluded file
- **WHEN** a Python config excludes `vendor/` and `vendor/lib.py` mentions the name twice
- **THEN** the answer ends with `not searched (excluded by config): vendor/lib.py — 2 mentions` and no repeat hint
