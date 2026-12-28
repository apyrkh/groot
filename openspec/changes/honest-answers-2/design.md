# Design

## Context

See proposal.md for the why. Facts that shape the approach:

- groot opens one file in each project that holds the identifier as a word, then asks the server. A project that uses the symbol under another name does not hold the word.
- "This answer may be incomplete" is a text that each command builds by hand. Four commands dropped a part of it.
- `safe-writes` (D12 item 2) already gives the 8 MB limit and, from the tree scan, the list of files and folders that could not be read.

## Goals / Non-Goals

**Goals:** cases a-g of D12 item 3 give the right answer or a note, on both engines, with no change of text and no visible delay for normal answers.

**Non-Goals:** the scanners of TS source (change `source-scanner`); test calls in the outline (D12 item 4); a module resolver in groot; gaps of an engine inside a loaded project.

## Probes

macOS, Node 24.18, 0.14.0 and a scratch prototype (not kept), both engines: `tsgo` 7.1.2 and `typescript-language-server` ("ts-ls"). The machine was in use, so times are rough.

**a. Other names.** Four packages, each with its own tsconfig.

| `refs` of a symbol | tsgo 0.14.0 | tsgo prototype |
|---|---|---|
| default export, `import build from` | 0 | 6 |
| `export { innerName as publicName }` | 2 | 9 |
| `export { default as Button }` | 2 | 4 |
| `import helper from`, then `export { helper }` | 3 | 5 |
| `import { deep as local }`, then `export { local }` | 3 | 5 |
| default export through a `paths` alias | 0 | 2 |

- ts-ls found all of these by name already, because its name search loads every project (up to 100). In a plain JS repo it missed `module.exports = makeWidget` with `const mk = require("./widget")`: 3 of 5 uses; tsgo found 1 of 5. The prototype finds 5 on both.
- The extra step took 2-20 ms when an alias exists (0.5 s on ts-ls when it had to load one more file).
- Looking for aliases in the places of the answer took about 270 ms for 3,000 files, read one by one. It is not needed when every project is loaded.
- The probe also showed 2 uses that tsgo did not return: `ns.default()` and `(await import("@m/a")).default()` in package `d`. Found while building: the probe was wrong. Its packages are CommonJS under `nodenext`, where `import()` gives the exports as `.default`, so the second line does not compile. With `"type": "module"` both engines return all forms.
- `rename` gives the same, complete edit with and without the alias projects, on both engines: a use under another name does not hold the old name, so there is nothing to change there.

**a2. `impl` through a type in between.** `Shape` ← `interface Sub extends Shape` ← `class Real implements Sub`, three packages. Both engines listed only `Sub`. With the names of the found types added to the search, both list `Real` too, in 7-9 ms more.

**c. Is an answer complete when groot does not wait?** The wait was cut from 15 s to 1 ms. 3,000 files in one project (6,000 refs), 100 loaded packages (200 refs), and the alias fixture, 5 runs each.

- tsgo: every answer complete, 15 of 15. It loads the project before it answers the request.
- ts-ls: every answer empty. `refs` had the "still loading" note, but the name lookup said `no symbol named "innerName"`.

**d. Engine switch.** A repo with one TypeScript 6 config, 9 commands, 4 runs each. 0.14.0: `refs`, `def`, `brief` and `rename` failed in 17 of 20 runs (`check`, `grep` and `mv` were fine). The prototype, which runs the tool once more when the engine changed during the run: 36 of 36 right, about 1.05 s (the start of ts-ls).

**e. Build folders.** `src/build/plan.ts` and a package `packages/build`, tracked by git; `dist/` committed; `build/gen.js` in no config.

- 0.14.0: `def` of a symbol in either folder says "no symbol named". `refs base` shows 2 of 4 uses with no note. `rename` is refused for every symbol that is used there.
- Prototype with the rule of decision 6: all symbols found, 4 of 4 uses, rename works, `dist/base.js` and `dist/base.d.ts` stay out, `build/gen.js` is "unknown". The same when the tsconfig has no `include`.

**g. UTF-16.** groot reads the file as UTF-8 and sends the broken text to the server. `refs` then loses 2 of 4 uses and `grep` finds nothing. With the text decoded by its byte order mark, both are complete, and `rename` still refuses to write that file.

**Normal speed:** `refs` of one name in this repo takes 0.22 s before and with the prototype (3 runs each).

## Decisions

1. **Aliases come from the server's own answer, step by step.** For each returned place, a provider hook says under which name the file exports it, or that it is the default export. New names go through the same step that loads projects; then groot asks again, until nothing new comes. No import graph and no resolver in groot. The step is skipped when every project is loaded.
2. **A default export is searched by its module, not by a name.** A project counts when a file holds, in quotes, a name that the package gives the module (`main`, `exports`), a `paths` key of a tsconfig that leads to it, a relative path that leads to it, or another path that ends in its file name (the folder name for `index`). Also: a key of `imports`, the folder of a package, a path from `baseUrl`. A path into another known package does not count: in a repo with 200 files called `utils`, each would be a false `not searched:` line. It may load a project too many. `mv` uses the same search: an import by package name, by `paths` or by folder does not hold the file name, and such importers in projects that were not loaded were missed on both engines.
3. **No line for `.default`.** Planned as a `not searched:` line, dropped: the gap was a mistake of the probe (see above), and the note would have been false.
4. **`rename` does not follow aliases**: it is complete without them (probe a). Tests lock this.
5. **One value for what is missing, one function that prints it.** The step that loads projects and the name search return the same small record (files not searched, too many, scan limit, unread files, files in skipped folders, failed requests, time still loading). `notes.ts` prints it in a fixed order. This replaces the lists of notes that each command makes by hand, and a new command cannot forget one. A failed `definition` or worktree request is a part of this record, not "none".
6. **Build folders: source, output or unknown.** `node_modules` and `.git` stay out always. For `dist`, `build` and `coverage` in a git tree:
   - *source*: git keeps the file and the nearest project config includes it. It is like any other file, for reading and for edits.
   - *output*: it lies in the `outDir` or `declarationDir` of a config. It stays out with no note: nothing is missing there.
   - *unknown*: all others (a script in no config, a bundle of another tool). Not searched, and a note counts the files that hold the name.

   Configs are read with what they extend: an `outDir` is often in a base config or in `tsconfig.build.json`.

   To search everything that git keeps was the other choice. A repo that commits `dist` would then list two matches for each symbol. A note for everything would add a line to each answer in such a repo.
7. **"Still loading" is not added for tsgo.** D12 item 3 lists it as a gap, and the first idea was to fix the race of the two timers, so that the note appears. The probe says that the note would be false, and `rename` would refuse complete edits in large repos. A server that does not answer at all ends in the request timeout, which is an error. So the timers stay, the comment and the spec say why, and a test holds it.
8. **Name lookup while ts-ls is loading counts as a cut search**: a match is listed, never run (exit 2), and "no symbol" names the reason.
9. **Engine switch: run the tool once more inside the same call**, when the engine of a server changed during the run and no write started. The check is made at the end of the run, also after a success, since some requests hide their errors. Sending only the failed request again is not enough: positions and loaded projects belong to the old server.
10. **Root outside git:** the nearest folder above with a workspace marker, when its patterns match the package of the current folder. A workspace that leaves the package out is another project: to search it makes the answer slow or cut. A plain `package.json` does not move the root, it only gives the note. The home folder and folders above it are never looked at: a stray `~/package.json` is common.
11. **UTF-16 is decoded in the runtime adapter**, so each reader gets the right text. The write check compares sizes in UTF-8, so it still refuses such a file.
12. **Two changes for item 3.** The seam: this change is about what groot searched, `source-scanner` is about how it reads one file. They share no code.

## Decisions without the user

- No "still loading" note for the default engine (7), against the wording of the item.
- `impl` through types in between is in scope: the same gap, about ten lines in the same step.
- The three classes for build folders (6), and that `rename` and `mv` may edit the source ones. A move *into* a folder with such a name is still refused.
- The root rule outside git (10), and a note instead of a guess.
- Item 3 is two changes; `docs/project-context.md` gets a line for it.

- `mv` prints the root note too: imports in the rest of the project are not updated.
- `impl` on ts-ls asks from one use in every project, not from the first 8 files: the limit had no note.
- `mv` lists the lines of `package.json` and tsconfig files that name the moved file, and does not edit them (asked for in the review).
- Files are checked for read permission in each call that looks up a name. Those that were read already are not checked again.

## Risks / Trade-offs

- [A CommonJS package under `nodenext` that loads one module by `import()` and by `* as` in one file] → tsgo returns no use of that file. A fault of the engine, no note.
- [A file over 8 MB in a build folder, in no config] → left out with no note: most likely a bundle.

- [A default export under a specifier that names neither the package, the file nor a `paths` key, for example a bundler alias] → not found, no note. Such an alias is unknown to TypeScript too, unless `paths` has it.
- [`mv` of the entry of a package, or of a file that a `paths` key names] → the imports are updated, `package.json` and `tsconfig.json` are not. The list of text mentions names these lines. To edit them is a guess: a package may name built files.
- [`module.exports = exports = f`] → both engines return no use in other files for this order (they do for `exports = module.exports = f`). A fault of the engine, no note.
- [A chain of new names through very many projects] → one step for each name: 100 projects in a chain take about 13 s with tsgo and 60 s with ts-ls. It ends at 100 projects.
- [An `import()` with no `.default`, as in `lazy(() => import("./Button"))`] → no server lists it as a use of the function.
- [A common alias or file name (`utils`) loads more projects] → slower, and past 100 projects a `not searched` note. Only for symbols that have such an export.
- [Outside git, two projects side by side with no marker above them] → groot searches one and does not know of the other. There is no fact to print.
- [A committed bundle of a tool other than `tsc`] → one more line for names that it holds.
- [More answers now have a second `def` match from a build folder] → these are real second symbols; before, one was hidden.
- [An answer that tsgo gave just before the switch came] → as today: groot waits for the config check before it asks.

## Order with `safe-writes`

- Needs from it: the 8 MB limit, the list of unread files from the scan, the grouping of matches in `workspace-symbol.ts`, the lock around the whole command (the repeat after a switch happens inside it).
- Touches the same places: `dependents.ts` (result type and file reader), `workspace-symbol.ts`, `shell.ts` (`symbolsNamed`), `rename.ts` and `move-file.ts` (notes, protected folders), `tool-core.ts` (`run`), `node.ts`. So start after it is merged and rebase first.
- Its real `rename` refuses with unread files; here the same list becomes a note for reading commands.
- Its search for the new name of a `rename` reads "all source files"; with decision 6 that includes source in build folders, with no extra work.
