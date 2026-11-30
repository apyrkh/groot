## MODIFIED Requirements

### Requirement: Open dependent projects
Before a cross-project query, the core SHALL offer one step that scans the server's root for a whole-word identifier in the provider's file types (skipping the provider's ignored directories), groups the matching files by the provider's project key, opens one file per group that has no open document yet (capped at 12), and then waits for readiness again. It SHALL report how many files it opened and whether the cap cut the list. A provider MAY mark files as isolated (a file the server sees only while it is open). Each isolated file SHALL be a group of its own, for any provider; the core SHALL NOT know why a file is isolated. The cap, the open-file limit and the `not searched` list SHALL treat isolated files the same way for every provider. A provider MAY also mark files as excluded by config. The step SHALL never open an excluded file; it SHALL return the excluded files that use the name, with their mention counts, in a separate list.

#### Scenario: Monorepo references
- **WHEN** a symbol in one package of the monorepo fixture is used in two other packages and the step runs before `references`
- **THEN** one file from each using package is opened and `references` returns the uses in all packages

#### Scenario: Already open
- **WHEN** every matching project already has an open document
- **THEN** no file is opened and no extra readiness wait happens

#### Scenario: Cap
- **WHEN** more than 12 projects match
- **THEN** 12 files are opened and the result says the list was capped

#### Scenario: Isolated files of a one-group provider
- **WHEN** a provider puts every file in one group and marks 3 files as isolated, and 2 of them use the name
- **THEN** those 2 files are opened, even though the group already has an open document

#### Scenario: Excluded file
- **WHEN** a provider marks a file as excluded and that file uses the name
- **THEN** the file is not opened and is returned in the excluded list with its mention count
