## ADDED Requirements

### Requirement: S7 result is recorded in C3
The outcome of S7 SHALL be written into `docs/project-context.md` C3 as "Spike S7. Java language server", with tool versions, numbers per server, the Java 25 support result, a recommended default engine and a proposed rule for the `java-provider` scope. A spike SHALL NOT change a locked decision; the engine choice goes to the user.

#### Scenario: S7 recorded
- **WHEN** S7 finishes
- **THEN** C3 has the S7 block, and C9 and the other parts of the plan keep their text

### Requirement: Spike scripts for private repos have an anonymous mode
A spike script that the user runs on a private repo SHALL accept the repo path, and SHALL have an output mode that prints only numbers and counts, with no paths, symbol names, module names or package names.

#### Scenario: Anonymous run
- **WHEN** `s7-java.ts` runs with the anonymous flag on any repo
- **THEN** its output and saved file contain no path, symbol, module or package name
