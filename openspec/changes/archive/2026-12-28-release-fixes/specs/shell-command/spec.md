## ADDED Requirements

### Requirement: Closest names
When a complete search finds no symbol with the name, the error SHALL name at most 3 closest names in place of the `groot symbols` hint: `no symbol named "<name>"; closest: <a>, <b>`. A closest name SHALL be a symbol of the workspace that differs by letter case, or by at most 2 letters added, left out, changed or exchanged (1 for a name of less than 6 letters; none for less than 4), the nearest first. With none, the text stays `try: groot symbols <name>`. No command SHALL run with a closest name, and a command that finds its symbol SHALL NOT look for one.

#### Scenario: One letter left out
- **WHEN** `groot def creatMainScene` runs and `createMainScene` is a symbol
- **THEN** stderr is `groot: no symbol named "creatMainScene"; closest: createMainScene`, and the exit code is 1

#### Scenario: Nothing close
- **WHEN** `groot def noSuchName` runs and no symbol is close to it
- **THEN** stderr is `groot: no symbol named "noSuchName"; try: groot symbols noSuchName`

### Requirement: A path in another project
When a path given to `rename`, `mv` or `grep` lies outside the workspace root, the error SHALL give the command that works: `<path> is outside this workspace (<root>); run it there: cd <folder> && groot <command>`, with the root of the other project as the folder and the paths relative to it. When `mv` names one path in the workspace and one outside it, or paths in two projects, the error SHALL say that it moves inside one project only. Nothing SHALL be written.

#### Scenario: Rename in another project
- **WHEN** `groot rename a b /work/other/src/x.ts:3` runs in `/work/mine`
- **THEN** stderr ends with `run it there: cd /work/other && groot rename a b src/x.ts:3`, and the exit code is 1
