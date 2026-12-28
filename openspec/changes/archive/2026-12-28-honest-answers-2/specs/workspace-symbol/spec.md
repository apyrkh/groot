# Spec Delta

## MODIFIED Requirements

### Requirement: Workspace symbol tool
The server SHALL offer `lsp_workspace_symbol` with `query` (string, required, not empty after trimming) and `limit` (integer, default 20, 1 to 100). It SHALL take no file: it searches the workspace root of the call, in every language that has source files there. The answer SHALL be plain text, one line per match in the server's order: `<name>  <label>  <path>:<line>`, with the path relative to the root and the 1-based line of the symbol. A symbol with a container SHALL be shown as `<container>.<name>`; a match without a range SHALL have no `:<line>`. Matches that lie in an ignored directory of the provider (for example `node_modules`) and duplicates SHALL be left out. So SHALL matches in a build folder (`dist`), unless the file counts as source (see ts-provider "Source in build folders").

#### Scenario: Symbol in a package with no open file
- **WHEN** the monorepo fixture has no open document and the query is `lookupToken`
- **THEN** the answer is `lookupToken  function  packages/core/src/lookup.ts:4`

#### Scenario: Several matches
- **WHEN** the query is `Token`
- **THEN** each match is on its own line with its label, path and line

#### Scenario: No match
- **WHEN** nothing matches the query
- **THEN** the answer is `no symbol matches "<query>"`

#### Scenario: Empty query
- **WHEN** the query is empty or only spaces
- **THEN** the result is the error `bad argument "query": must not be empty`

#### Scenario: Source in a folder named build
- **WHEN** `src/build/plan.ts` is tracked by git, included by the tsconfig, and exports `makePlan`
- **THEN** the query `makePlan` lists it, and `groot def makePlan` prints it
