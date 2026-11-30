## MODIFIED Requirements

### Requirement: Completeness against rg
For each task whose answer is a set of places (references and rename), the benchmark SHALL compute an oracle file set with `rg -w <name>` over the whole workspace, limited to the task's file globs and to files that `rg` does not ignore. It SHALL sort each oracle file into one class:
- **found**: the groot flow's final answer lists the file;
- **named**: the answer names it as `not searched`, or as `not searched (excluded by config)`;
- **explained**: the committed notes file lists it for this task with a reason that it is not a reference;
- **known miss**: the notes file lists it as a real miss with a cause;
- **unexplained**: none of the above.

Files that groot lists and `rg` does not find SHALL be reported as groot-only, for information. The baseline flow's file set SHALL be checked against the same oracle and its misses and false hits (explained files it returns) reported. The check SHALL work on files, not lines. Excluded-by-config lines SHALL NOT make the groot flow repeat the call or run a text search.

#### Scenario: Comment mention
- **WHEN** `rg -w` finds the name only in a comment of a file, and the notes file lists that file for the task as "comment"
- **THEN** the file is `explained` and the run does not fail

#### Scenario: Silent miss
- **WHEN** a test file uses the symbol, groot neither lists it nor names it as `not searched`, and the notes file does not list it
- **THEN** the run prints the file with up to 3 of its `rg` lines as `unexplained` and exits with an error

#### Scenario: Excluded file
- **WHEN** the answer ends with `not searched (excluded by config): vendor/lib.py — 2 mentions`
- **THEN** `vendor/lib.py` is `named`, and the groot flow makes no extra call for it
