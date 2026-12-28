# rename Specification

## Purpose
`rename`: a safe, workspace-wide rename of one symbol, applied to disk.

## Requirements

### Requirement: Input
`rename` SHALL take the common position input (`file`, `line`, `symbol`, `column`), `newName` (required, not empty, no whitespace) and `dryRun` (default false). The symbol SHALL be resolved by the A2 rules. A `file` whose real path (symlinks resolved) is outside the workspace root SHALL be refused, also with `dryRun`, before any server is asked, with the one line `the file is outside the workspace root: <path>`, and nothing SHALL be written.

#### Scenario: Bad new name
- **WHEN** `newName` is empty or has whitespace
- **THEN** the result is the input error `bad new name: must not be empty or contain whitespace` and nothing is sent to the server

#### Scenario: Same name
- **WHEN** `newName` equals the current name
- **THEN** the result is an error saying the name is unchanged, and nothing is written

### Requirement: Rename check and edit request
The tool SHALL open the dependent projects of the symbol and wait for readiness before it asks for the edit, so cross-package uses are included. When the server supports `prepareRename`, the tool SHALL call it first, and a refusal SHALL give a clear "cannot rename here" error. When the server rejects `newName` or the rename, its message SHALL be returned as an error and nothing written. When files that use the name lie in projects that are not loaded (see read-tools "Dependents before references"), a real rename SHALL refuse with a one-line reason that names the files (at most 5, with a count) and writes nothing; a dry run SHALL go on and show the same `not searched:` lines. The reason SHALL start `rename not started, nothing written:` and SHALL name the way on with the flag: `Use --dry-run for the edits known now and change the rest by hand`. It SHALL NOT say to repeat the command. When the walk limit was hit, the capped note SHALL be shown too.

#### Scenario: Not renameable position
- **WHEN** the position is not a renameable symbol (a keyword, a string, whitespace)
- **THEN** the result is an error that starts with `cannot rename`, and no file changes

#### Scenario: Invalid new name
- **WHEN** the server refuses `newName`
- **THEN** the result is an error with the reason and no file changes

#### Scenario: Server still warming up
- **WHEN** readiness hit its cap and the call is not a dry run
- **THEN** nothing is written, and the result says that the server was still loading and names `--dry-run`

### Requirement: Cross-package rename
A rename of a symbol used in other packages of the workspace SHALL change every use in every package, including spec projects.

#### Scenario: Monorepo
- **WHEN** an exported function used in two packages (one with a spec file) is renamed
- **THEN** the declaration and all uses in all files are changed and no file keeps the old name

#### Scenario: From a use site
- **WHEN** the rename starts at a use of an imported symbol in another file
- **THEN** the declaration and every use are renamed, with no `old as new` alias added

#### Scenario: Named re-export
- **WHEN** a renamed symbol is re-exported by name (`export { x } from`)
- **THEN** the code stays valid and the output has an `(old name kept at <path>:<line>:<col> ...)` line for that place

#### Scenario: Private name
- **WHEN** the old name is a private name `#x` and `newName` has no `#`
- **THEN** the result is an input error and nothing is written

#### Scenario: Shorthand property and aliased import
- **WHEN** a local used in a shorthand property `{ x }` is renamed, or the local name of an aliased import `a as b`
- **THEN** the code stays valid: `{ x: y }`, and only the local alias is renamed

### Requirement: Pre-write guard
Every file in the edit SHALL be synced through the document store. New texts SHALL be computed in memory from the synced snapshot (UTF-16 positions, edits applied from the end). Just before writing, the tool SHALL compare each file on disk with its snapshot (mtime, size and content). On any difference, the whole rename SHALL be aborted with nothing written and a message that names the file. The write phase SHALL NOT be cancellable: a cancel before it writes nothing, and a cancel during it lets all files finish, then the answer says the rename was applied and lists the files, and one warning line with the files is logged to stderr.

#### Scenario: Not UTF-8, read-only or hard-linked
- **WHEN** a touched file is not valid UTF-8, has no owner write bit, or has more than one hard link
- **THEN** the rename is refused with that file named and nothing is written

#### Scenario: Concurrent edit
- **WHEN** a touched file is changed on disk after the edit was computed and before the write
- **THEN** no file is written, the result is an error naming the changed file, and every file keeps its content

### Requirement: Atomic write and rollback
Each file SHALL be written to a temp file in its own directory (for a moved file, the directory of its new path) and renamed over the original or onto the new path, keeping its file mode. A moved file's old path SHALL be removed only after every file is in place. The BOM and the line endings of the original SHALL be kept. If any step fails, the files already replaced SHALL be restored to their old content, a new path SHALL be removed, an old path SHALL be restored, and the temp files removed. If a restore is impossible, the message SHALL name that file. A rename moves no file; `mv` uses the same write.

#### Scenario: Write failure
- **WHEN** the replace of the second file fails
- **THEN** the first file is restored, no temp file is left, and the result is an error; an OS error text in it names the file it was meant for, never the temp file

#### Scenario: Write failure with a file rename
- **WHEN** a write moves `Base.ts` to `Root.ts` (a file move) and the replace of another file fails
- **THEN** `Base.ts` has its old content, `Root.ts` does not exist, and the result is an error

#### Scenario: BOM and CRLF
- **WHEN** a renamed file has a BOM and CRLF line endings
- **THEN** after the rename it still has both, and only the symbol text changed

### Requirement: Text mentions not renamed
After the edit is planned, `rename` (applied or `dryRun`) SHALL scan the source files that the provider claims, outside its ignored directories and up to the 8 MB file size limit of `groot grep`, for the old name as a whole word, and SHALL list each line that holds a match at a place the rename does not edit. The scan SHALL be a plain text scan with no new dependency and SHALL use the same whole-word rule as the dependents step. It SHALL run on the text before the write and SHALL be language-neutral: the tool SHALL NOT classify the mentions. The list SHALL come after the `(old name kept ...)` line and before the notes, as a header line `text mentions not renamed (N lines in M files):` and then one line per mention, `<path>:<line>: <source line>`; lines in files that the rename also edits SHALL come first, then lines in other files, each group in path then line order; the source line trimmed and cut at 100 characters with `…`, with the cut window keeping the first match of the name in view. At most 10 mention lines SHALL be shown; a cut SHALL say `+N more in M files`. Nothing SHALL be printed when there is no mention. A file over the limit SHALL be named in a note, `(not scanned for text mentions, over 8 MB: <files>)`. A cancelled call SHALL NOT change the rename result; for a file that cannot be read see "Files that cannot be read".

#### Scenario: Comment and test title left
- **WHEN** a rename leaves the old name in a comment and in a test title
- **THEN** the output ends its edit lines with `text mentions not renamed (2 lines in 2 files):` and the two `<path>:<line>: <text>` lines, and the files are unchanged at those places

#### Scenario: Untyped call
- **WHEN** a rename cannot link a call on an untyped value (`ctx.invoke(...)` where `ctx` is `any`)
- **THEN** that line is listed as a text mention

#### Scenario: Many mentions
- **WHEN** 25 lines in 6 files mention the old name
- **THEN** 10 lines are shown, followed by `+15 more in N files`, and the header counts 25 lines in 6 files

#### Scenario: Edited files first
- **WHEN** 2 lines in an edited file and 15 lines in other files mention the old name
- **THEN** the 2 lines from the edited file are the first lines of the list, then 8 lines from the other files, then `+7 more in N files`

#### Scenario: Edited places are not listed
- **WHEN** every match of the old name is an edit of the rename
- **THEN** no `text mentions` line is printed

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** the same list is printed and no file is written

### Requirement: Text mentions in files no server reads
`rename` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the old name, scanned on the text before the write, with the wording `(also <N> text mentions in <M> <exts> files, not checked, not renamed)`, after the `text mentions not renamed` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them. For a local (see read-tools), judged at the declaration that the rename edits, there SHALL be no note.

#### Scenario: Dry run in an Astro project
- **WHEN** `groot rename formatDate formatDay --dry-run` runs and 3 lines of 2 `.astro` files name `formatDate`
- **THEN** the output lists the TS edits and ends with `(also 3 text mentions in 2 .astro files, not checked, not renamed)`

### Requirement: Edit validation (TS)
The tool SHALL accept `changes` and `documentChanges` with text edits. When an edit has a non-empty `documentChanges`, the tool SHALL use only them and ignore `changes` (the LSP rule). An edit that covers several uses at once (one wide edit for several uses in a file) SHALL be split into one edit per use when its only change is the old name to the new name at whole-identifier places; any other edit SHALL still have to replace exactly the old name. The tool SHALL refuse the whole rename, with a clear message and no write, when the edit holds a resource operation (create, rename or delete of a file), a file outside the workspace root, or a file under `node_modules`, `.git` or another ignored directory, or when edits of one file overlap.

#### Scenario: Resource operation
- **WHEN** the server answers with a file create or a file rename
- **THEN** the result is an error naming the operation and no file changes

#### Scenario: Wide edit
- **WHEN** the server sends one edit from the import of `Base` to its use 2 lines below, whose new text differs only in `Base` → `Root` at those two places
- **THEN** the rename applies two edits, and the output lists both positions

#### Scenario: Edit outside the root
- **WHEN** an edit targets a file outside the workspace root or under `node_modules`
- **THEN** the result is an error naming the path and no file changes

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

### Requirement: Files of the same name (TS)
An import of `src/lib.ts` can also mean a source file of the same folder and name with another extension (`src/lib.js`, `src/lib.d.ts`): TypeScript takes one, and at run time it may be another. When a rename (applied or `dryRun`) edits files other than those of the declarations, and such a file next to a declaration still holds the old name and is not edited, the answer SHALL have the note `(<files> still use "<old>": an import of <file> can also mean them. Rename there too, or build again if it is compiler output)`. A file that git ignores SHALL NOT be named.

#### Scenario: Compiler output kept in git
- **WHEN** git keeps `src/lib.ts`, `src/lib.js`, `src/lib.d.ts`, `src/use.ts` and `src/use.js`, and `boom` of `src/lib.ts` is renamed
- **THEN** `src/use.ts` and `src/use.js` are edited, `src/lib.js` and `src/lib.d.ts` are not, and the note names these two, with and without `allowJs`

### Requirement: Large files count as uses
When groot looks for the projects that use a name, it SHALL read files up to 8 MB. A larger file SHALL count as a file that may use the name, so its project is loaded and the language server decides.

#### Scenario: Use in a large file of another package
- **WHEN** only `packages/d/src/big.ts` (1.1 MB) of package d uses a function of package a, and `groot rename oldName newName packages/a/src/index.ts:2` runs
- **THEN** `big.ts` holds the new name too

### Requirement: Files that cannot be read
When a source file or a folder of the workspace exists but cannot be read, a real rename SHALL be refused before the write: `rename not started, nothing written: <n> file(s) could not be read and may use "<name>": <paths>` (at most 5 paths and a count), with the way on, `--dry-run`. A dry run SHALL show the edits and one note with the same paths. A file that was deleted meanwhile is not an unread file.

#### Scenario: No read permission
- **WHEN** a source file has no read permission and a real rename runs
- **THEN** nothing is written, stderr names the file, and the exit code is 1

#### Scenario: Dry run
- **WHEN** the same rename runs with `--dry-run`
- **THEN** the edits are listed, followed by a note that names the file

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

### Requirement: Time grows with the number of uses
The time to turn the server's edit into new file texts SHALL grow in line with the number of edits in a file, not with its square. The same holds for `mv`.

#### Scenario: 16,000 uses in one file
- **WHEN** a name with 16,000 uses in one file of 1.2 MB is renamed with `--dry-run`
- **THEN** the answer lists the edits, and the run takes a small part of the 32 s that 0.14.0 took

### Requirement: Symbol exported under another name
A rename of a symbol that is exported under another name SHALL change the symbol and keep the other name. Uses of the other name in other projects are no uses of the old name: they SHALL NOT be changed, and SHALL NOT refuse the rename.

#### Scenario: Renamed export
- **WHEN** `a` has `export { innerName as publicName }`, `b` uses `publicName`, and `groot rename innerName inner` runs
- **THEN** the declaration and `export { inner as publicName }` are written, `b` is unchanged, and all packages compile

#### Scenario: Default export
- **WHEN** `export default function makeWidget` is imported in `b` as `build`, and `groot rename makeWidget make` runs
- **THEN** only the declaration changes, and all packages compile

### Requirement: Source in a build folder is edited
A file that counts as source (see ts-provider "Source in build folders") SHALL be edited like any other source file. A file under a build folder that does not count as source SHALL still refuse the rename.

#### Scenario: Use in a source folder named build
- **WHEN** `src/build/plan.ts` is tracked by git and included by the tsconfig, and uses `base`
- **THEN** `groot rename base root` changes it too

#### Scenario: Committed output
- **WHEN** the server's edit holds a file in a committed `dist` that is the `outDir`
- **THEN** the rename is refused and names the file

### Requirement: Edit of a file that the server read itself
Most files of an edit are first read by the server, and by groot only after the edit was computed. When the change time of such a file (`ctime`: a program that sets the old `mtime` back does not hide the write) is later than the start of the server, `rename` and `mv` SHALL abort with nothing written and `<path> changed while the edit was computed (run the command again)`: the positions of the edit may belong to the older text. A file time in the future SHALL NOT count.

#### Scenario: New line above an import during a move
- **WHEN** another process adds a line at the top of an importer after the server computed the edit of `groot mv` and before groot reads that file
- **THEN** nothing is written, no folder is left, and the error names the importer

#### Scenario: Edit that keeps the old time and size
- **WHEN** that other process moves the text of the importer and sets the old size and `mtime` again (`cp -p`, `rsync -t`)
- **THEN** nothing is written, and the error names the importer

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
