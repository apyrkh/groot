## ADDED Requirements

### Requirement: Sides of a kept name
An edit that keeps the old name beside the new one (`{ new: old }`, `{ old: new }`, `new as old`) SHALL have the new name where the renamed symbol is used. Before a real or a dry rename, the tool SHALL show the server the old texts with each shorthand written out (`{ old: old }`), without a write, and ask for the references of the declaration: a side that is one gets the new name. When both sides are, the shorthand SHALL stay one (`{ new }`), and the old name is not kept there. Then the tool SHALL ask in the edited texts: the new name of each edit that keeps the old name must be a reference. An old name that belongs to a package (`import { test as check }`) SHALL NOT be listed as kept: no rename goes on there. When the new name is not a reference there, a real rename SHALL be refused with the places and nothing written, and a dry run SHALL say so in a note.

#### Scenario: A class from a dynamic import
- **WHEN** `src/dyn.ts` has `const { Boom } = await import("./lib"); throw new Boom();`, and the class `Boom` of `src/lib.ts` is renamed to `Crash`, on either engine
- **THEN** the line becomes `const { Crash: Boom } = await import("./lib"); throw new Boom();`

#### Scenario: A class in an object literal
- **WHEN** a file has `export const o = { Boom }; o.Boom` for an imported class `Boom` that is renamed to `Crash`
- **THEN** the literal becomes `{ Boom: Crash }`, and `o.Boom` stays

#### Scenario: Other forms
- **WHEN** the class is taken by a nested pattern, a pattern with a default, a parameter `({ Boom }: typeof lib)`, `for (const { Boom } of [lib])`, or `({ Boom } = lib)`
- **THEN** the type checker finds no error after the rename

#### Scenario: Both sides are the class
- **WHEN** `const mock: typeof lib = { Boom }` has the imported class `Boom` of `lib`, which is renamed to `Crash`
- **THEN** the line becomes `const mock: typeof lib = { Crash }`

#### Scenario: A type that asks for the old name
- **WHEN** `boom` of `interface T` is renamed to `crash`, and `src/a.ts:2` has `({ boom }: Pick<T, "boom">) => boom`
- **THEN** the rename is refused with `rename not started, nothing written: at src/a.ts:2 the language server does not take the new name for the renamed symbol (often a type there still asks for "boom"). Change these lines by hand first, then rename again`

## MODIFIED Requirements

### Requirement: New name already in use
Before the write, a rename SHALL prove with the language server that every renamed place still means the renamed symbol, that no other place starts to mean it, and that no file that had the new name gets a new error at it. A use of what an exported alias stands for (`export { New as Old }` renamed to `New as New`), and a place that keeps the old name since a shorthand was split (`{ old: new }`), SHALL NOT count: their meaning is the same. Otherwise, or when the server cannot answer, a real rename SHALL be refused. The error SHALL name the places (at most 5, with a count) and the way on: another name, or `--dry-run`.

#### Scenario: A parameter hides the new name
- **WHEN** `limit` is renamed to `max`, and `clamp(max: number)` returns `Math.min(max, limit)`
- **THEN** nothing is written, and stderr starts with `groot: rename not started, nothing written: "max" is already used here, and 1 place would change meaning:` and names the line of `Math.min`

#### Scenario: The new name takes over another use
- **WHEN** `a` is renamed to `fetch` in a file that calls the global `fetch`
- **THEN** nothing is written, and stderr names the line of that call

#### Scenario: Two declarations in one scope or type
- **WHEN** a constant, function, import, property or method is renamed to the name of another one in the same scope, type or base class of the workspace
- **THEN** nothing is written, and stderr names a line of the other one

#### Scenario: Another declaration that nothing uses
- **WHEN** `const p = 1; const q = 2; return p;` is in a function, and `p` is renamed to `q`
- **THEN** nothing is written, and stderr names the line of `q`

#### Scenario: The new name starts the old one
- **WHEN** `userId`, used in `{ userId }`, is renamed to `user`, and `user` is in a comment
- **THEN** the rename is applied

#### Scenario: The name in an unrelated place
- **WHEN** the new name is only used in another function, as a property of another object, in a string or in a comment
- **THEN** the rename is applied, with no note about it

#### Scenario: Kept old name in a re-export
- **WHEN** `a` is renamed to `b`, `export { a } from` keeps the old name, and `b` is in a comment
- **THEN** the rename is applied

#### Scenario: Dry run
- **WHEN** the rename of the first scenario runs with `--dry-run`
- **THEN** the edits are listed, with the note `("max" is already used here: 1 place would change meaning: <path>:<line>; without --dry-run this rename is refused)`

#### Scenario: An alias that gets the name of its class
- **WHEN** a file has `import { Crash } from "./lib"; export { Crash as Boom };`, and `Boom` there is renamed to `Crash`
- **THEN** the rename is applied, also in the files that import `Boom` from it

### Requirement: Output format (TS)
The output SHALL start with `Renamed <old> → <new>: N edit(s) in M file(s) (applied)`, or with `Would rename <old> → <new>: N edit(s) in M file(s) (dry run, nothing written)` when `dryRun` is true. It SHALL be followed by one line per file, in path order: `<path>: <line>:<col>, <line>:<col>`, with 1-based positions in the text before the rename and paths relative to the root. At most 30 files and 8 positions per file SHALL be listed; every cut SHALL say how many are left. Edits whose new text is more than `newName` SHALL be listed in a note. After a write, one place: `(old name kept at <path>:<line>:<col>; code that uses it there is not renamed; to go on: groot rename <old> <new> <path>:<line>:<col>)`; several: `(old name kept at N places; code that uses it there is not renamed; to go on, run one:)`, then one such command per line, at most 8. The place SHALL be that of the old name after the write, so the command runs as printed. In one line, the last place comes first: a rename there does not move the others. In a dry run the note SHALL be `(old name would be kept at <places>; code that uses it there is not renamed)`, with the places before the write and no command. `dryRun` SHALL write nothing and touch no file.

#### Scenario: Applied
- **WHEN** a rename is applied
- **THEN** the first line ends with `(applied)` and the list matches the files changed

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** the first line starts with `Would rename`, the list is the same as for a real run, and no file or its mtime changes

#### Scenario: The command after a kept name
- **WHEN** a rename answers with a kept old name and the printed command is run
- **THEN** the old name there is renamed too, and the code still has no type error
