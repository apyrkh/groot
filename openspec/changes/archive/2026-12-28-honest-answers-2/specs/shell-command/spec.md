# Spec Delta

## ADDED Requirements

### Requirement: Name lookup while the server is loading
When the language server was still loading during a name lookup, the lookup SHALL count as cut: a match is listed with the cut header (exit 2) and no command runs from it. This SHALL hold also with a file argument: the matches in that file are listed. With no match the error SHALL be `no symbol named "<name>" yet: the language server was still loading after <s> s; try: groot grep <name>`.

#### Scenario: Server still loading
- **WHEN** the server is not ready after the wait and has no match for `foo`
- **THEN** `groot def foo` prints the error with the time, and the exit code is 1

#### Scenario: One match while loading
- **WHEN** the server is not ready after the wait and returns one match for `foo`
- **THEN** `groot rename foo bar` writes nothing and lists the match, and the exit code is 2

### Requirement: Name in files that were not searched
When files that a name lookup did not search may hold the name, `def`, `hover`, a list of matches and the "no symbol" error SHALL say so with the notes of read-tools "Texts of the notes": for unread files, and for unknown files in a build folder that hold the name.

#### Scenario: Script in a build folder
- **WHEN** `build/gen.js` is tracked, no project config includes it, it declares `onlyScript`, and `groot def onlyScript` runs
- **THEN** stderr says that 1 file under `build` names it and gives `groot grep onlyScript build`, and the exit code is 1

#### Scenario: Same name in source and in an unknown build file
- **WHEN** `both` is declared in `src/base.ts` and in `build/gen.js`, and `groot def both` runs
- **THEN** the definition in `src/base.ts` is printed, followed by the note about `build`

### Requirement: Workspace root
The workspace root SHALL be the nearest folder with `.git`, from the working directory up. Without one it SHALL be the nearest folder with `pnpm-workspace.yaml` or a `package.json` with `workspaces`, below the home folder, whose patterns match the package that the working directory is in (or when no package.json lies between them). Without one it SHALL be the working directory.

#### Scenario: Git first
- **WHEN** a package of a workspace is a git repository of its own
- **THEN** the root is that package, as before

#### Scenario: Package of a workspace without git
- **WHEN** there is no git, the root `package.json` has `workspaces`, `packages/b` uses `shared` of `packages/a`, and `groot refs shared` runs in `packages/a`
- **THEN** the use in `packages/b` is listed, with no note

#### Scenario: Workspace that leaves the package out
- **WHEN** there is no git, a folder far above has `workspaces: ["packages/*"]`, and `groot refs shared` runs in `old/mine`, which has a `package.json`
- **THEN** the root is `old/mine`, with no note

### Requirement: Note for a root that is a part of a project
When the root is only the working directory and a folder above it, below the home folder, holds a `package.json`, `tsconfig.json` or `jsconfig.json` (not a workspace that leaves the package out), the answers of `refs`, `brief`, `impl`, `rename` and `mv` and the "no symbol" error SHALL end with `(no git or workspace root: only this folder was searched; run it in <folder> to search the whole project)`.

#### Scenario: Folder of a project without git
- **WHEN** there is no git and no workspace, and `groot refs shared` runs in `src` of a folder with a `package.json`
- **THEN** the answer ends with the note, which names that folder as `..`

#### Scenario: Stray package.json in the home folder
- **WHEN** the only `package.json` above is in the home folder
- **THEN** the root is the working directory, and there is no note

### Requirement: Files that grep cannot read
`groot grep` SHALL name files and folders in its scope that exist but cannot be read: `(could not read <paths>)`, at most 3 paths and `+N more`. A file given by name that cannot be read SHALL be an error. A UTF-16 file with a byte order mark SHALL be searched as text.

#### Scenario: No read permission
- **WHEN** one file in the scope has no read permission
- **THEN** the hits of the other files are printed, followed by the note with that file, also after `no hits`

#### Scenario: UTF-16 file
- **WHEN** a UTF-16 file with a byte order mark holds `widget` on line 1
- **THEN** `groot grep widget` lists that line
