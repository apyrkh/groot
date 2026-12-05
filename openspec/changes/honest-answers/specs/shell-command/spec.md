## ADDED Requirements

### Requirement: Text search in a folder the scan leaves out
When a folder argument of `groot grep` is inside the root and the tree scan keeps no file under it (a folder under `node_modules` or another folder the provider skips, a gitignored folder), the search SHALL walk that folder on its own: every file under it, with no folder skipped below it but `.git` (a package ships its code in `dist`), up to the walk limit, with the same file size, binary, test and structure rules. Only a folder with no file at all under it SHALL keep the error `no file to search under <folder>`.

#### Scenario: A package under node_modules
- **WHEN** `groot grep createConnection node_modules/vscode-languageserver/lib` runs
- **THEN** the hits in that folder are printed with exit code 0

#### Scenario: Search without a path
- **WHEN** `groot grep createConnection` runs in the same root
- **THEN** no file under `node_modules` is searched, as before
