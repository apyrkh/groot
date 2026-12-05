## MODIFIED Requirements

### Requirement: Spike scripts for private repos have an anonymous mode
A spike script that the user runs on a private repo SHALL accept the repo path, and SHALL have an output mode that prints only numbers and counts, with no paths, symbol names, module names or package names.

#### Scenario: Anonymous run
- **WHEN** such a spike script runs with its anonymous flag on any repo
- **THEN** its output and saved file contain no path, symbol, module or package name
