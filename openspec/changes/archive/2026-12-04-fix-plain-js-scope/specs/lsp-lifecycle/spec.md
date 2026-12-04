## MODIFIED Requirements

### Requirement: Open dependent projects
Before a cross-project query, the core SHALL offer one step that scans the server's root for a whole-word identifier in the provider's file types (skipping the provider's ignored directories), groups the matching files by the provider's project key, opens one file per group that has no open document yet (capped at 12), and then waits for readiness again. It SHALL report how many files it opened and whether the cap cut the list. A provider MAY mark files as isolated (a file the server sees only while it is open). Each isolated file SHALL be a group of its own, for any provider; the core SHALL NOT know why a file is isolated. The cap, the open-file limit and the `not searched` list SHALL treat isolated files the same way for every provider. When the provider marks every source file of the root as isolated (for TS: no project config at all), there is no project to load, so the 12-file cap SHALL NOT apply: the step SHALL open every file that uses the name, bounded only by the open-file limit; the rest SHALL be named as not searched, with the "too many" way on.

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

#### Scenario: Every file isolated
- **WHEN** the provider isolates every file and 30 files use the name
- **THEN** all 30 files are opened and none is named as not searched

#### Scenario: Every file isolated, past the open-file limit
- **WHEN** the provider isolates every file and 55 files use the name, with none open
- **THEN** 48 files are opened, the other 7 are named as not searched, and the result says they cannot all stay loaded at once
