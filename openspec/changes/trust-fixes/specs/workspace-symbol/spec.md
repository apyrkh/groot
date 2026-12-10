## ADDED Requirements

### Requirement: Main checkout copies in a git worktree
When the workspace root is a linked git worktree (its `.git` is a file that names a git dir whose common dir is `<main>/.git`), a match whose file lies outside the root and inside `<main>` SHALL be left out when the matches also hold the same name on the same line in the file at the same path relative to the root. Such a match is the same symbol seen through the main checkout, not a second symbol. It SHALL not count in the total. The search data SHALL keep, for each left-out match, the file inside the root and the path of the left-out file, so a front end can also ask at the left-out copy. In a plain checkout, and for a match outside the root with no such copy inside, nothing SHALL change.

#### Scenario: Worktree without its own install
- **WHEN** the root is a worktree at `<main>/.claude/worktrees/x`, the worktree has no `node_modules`, the main checkout links a workspace package in its `node_modules`, and the query is `homeTitle`
- **THEN** the answer is one line, `homeTitle  function  packages/domain/src/home.ts:5`, on tsgo and on typescript-language-server

#### Scenario: Plain checkout
- **WHEN** the same query runs in the main checkout
- **THEN** the answer is the same one line as before this change

### Requirement: Member and top-level data
Each match in the search data SHALL say whether it is a member (its symbol kind is method, property, field or enum member) and whether it is top level (not a member and without a container). The text of the answer SHALL not change.

#### Scenario: Function and same-named members
- **WHEN** `hiddenIds` is a top-level function in one file, and an interface property, a class method, a type-literal property and an enum member in another
- **THEN** the data marks the function as top level and not a member, and the four others as members
