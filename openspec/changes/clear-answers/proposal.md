# Proposal

## Why

Agents used 0.15.0 in real work and sent feedback on 2026-12-28. groot prevented one mistake: two functions had one name, and `refs` stopped and showed both. Four answers were unclear or hid something. Each was reproduced on 0.15.0:

- A test called a function inside a string. `refs --tests` said that no test uses it, so an agent could delete it.
- After a rename, 10 "text mentions not renamed" were real uses of another type with a member of the same name. They look like missed places.
- In a list of several matches, a script came before the main code: `scripts/load.ts`, then `src/zload.ts`. Tests are last already.
- `no test uses it directly; 1 use in 1 test file` sounds like a contradiction.

The check of the feedback found a fifth: a declaration on one line with an `import` is missing in every answer (`import { a } from "./a"; export const b = 1;` gives `no symbol named "b"`).

## What Changes

- `refs --tests` names the test files that hold the name in a string.
- `rename` shows uses of another symbol of the same name as one count line, apart from the text mentions.
- In the list of matches, exported declarations in files that a project config owns come before the ones in files that no config owns.
- A clear header when the only uses in test files are outside every test.
- A declaration after an import on the same line is found.
- `--help` says that `groot def <name> … --no-body` checks a list of names.

Version 0.16.0: texts and the order of a list change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shell-command`: "Ranking and list", "Header and pages of uses in tests"; new "Name in strings of tests".
- `rename`: "Text mentions not renamed"; new "Uses of another symbol of the same name".
- `ts-provider`: new "Declaration on the line of an import".

## Impact

`src/tools/test-references.ts`, `src/tools/format/test-references.ts`, `src/tools/rename.ts`, `src/tools/format/rename.ts`, `src/core/mentions.ts`, `src/shell/resolve.ts`, `src/providers/ts/outline.ts`, `src/shell/format.ts` (help), tests and goldens, CHANGELOG. More server requests after a rename that leaves mentions.

Not in this change: a new command for a list of names (`def` answers it), and search in numbers, comments, JSON, CSS or Markdown (`rg` is the right tool).
