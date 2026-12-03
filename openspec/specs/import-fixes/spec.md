# import-fixes Specification

## Purpose
`lsp_fix_imports`: for the files the agent names, add the missing imports the language server is sure of and remove unused imports, applied to disk with the same safety rules as `lsp_rename`, and list the names where the agent must choose.

## Requirements

### Requirement: Input
`lsp_fix_imports` SHALL take `files` (1 to 20 paths, absolute or relative to the root) and `dryRun` (default false). Before anything is sent to a server, the tool SHALL refuse with an input error and no write when a file does not exist, is a folder, is outside the workspace root, or is under `.git` or an ignored directory of its provider. Files of different languages MAY be named in one call; each is served by its own server. A file named twice (another spelling of the same path) SHALL count once.

#### Scenario: Missing file
- **WHEN** one of the named files does not exist
- **THEN** the result is an error naming that file, and no file is written

### Requirement: Support check
A file SHALL be fixed only when its provider defines how to read an import quick fix (the module it imports from) and its server declared code action support. Otherwise the file's section SHALL say in one line that import fixes are not supported for that language or engine, and the other files SHALL still be fixed. The tool itself SHALL hold no language rules: what counts as an import fix comes from the provider. The tool SHALL use only the `edit` of a code action (resolving the action when it has no edit and the server can resolve) and SHALL NOT run a server command.

#### Scenario: Java file
- **WHEN** a `.java` file is named
- **THEN** its section says import fixes are not supported for Java, and no Java file changes

#### Scenario: Action with a command only
- **WHEN** an import action has a command but no edit, and cannot be resolved to an edit
- **THEN** it is not applied, and no command is sent to the server

### Requirement: Missing names and candidates
For each named file the tool SHALL read the current diagnostics (as `lsp_diagnostics` does). For each error whose range is one identifier on one line, the name SHALL be the source text of that range; names SHALL be grouped, and the tool SHALL ask the server for quick fixes (`textDocument/codeAction`, kind `quickfix`) once per name, with that diagnostic. The candidates of a name SHALL be the quick fixes the provider reads as a single import fix, each with its module as the server names it, in the server's order. Actions of any other kind SHALL be ignored, even when the server returns them. At most 50 names per file and pass SHALL be asked; a name with no candidate, several candidates, or already added SHALL NOT be asked again in the call, and when a file has more names left after the last pass, its section SHALL say how many were checked.

#### Scenario: One candidate
- **WHEN** `Data` is used but not imported, and the server offers only `Add import from "./component"`
- **THEN** `Data` has one candidate, `./component`

#### Scenario: Other quick fixes
- **WHEN** the server also offers "Add missing function declaration" or "Change spelling" for a name
- **THEN** those are not candidates and are never applied

### Requirement: Ambiguity rule
A name with exactly one candidate SHALL be added with that candidate's edit. A name with two or more candidates SHALL NOT be added: the tool SHALL NOT pick one, not even the server's first, and SHALL list the name, the line of its first use and its candidates. The tool SHALL NOT use a server "add all missing imports" or "fix all" action, because those pick a module for every name without saying so. A name with no candidate SHALL NOT be listed by name; it counts in the errors left.

#### Scenario: Two modules export the name
- **WHEN** `format` is exported by `src/lib/date.ts` and `src/lib/money.ts` and is used in `src/app.ts`
- **THEN** no import of `format` is written, and the output lists `format` with both modules

#### Scenario: Re-exports
- **WHEN** `isArray` can be imported from `@vue/shared` or from `../../shared/src/general`
- **THEN** it is not added, and the output lists both candidates

### Requirement: Adding in passes
The tool SHALL add names in passes. One pass SHALL apply, per file, the edits of names with one candidate, at most one name per module, and only edits that do not overlap or start at the same place (two new import lines go to two passes, so the server places the second next to the first). Edits SHALL stay inside the named file; an edit for another file SHALL refuse the whole call. After a pass is written and synced, the next pass SHALL read the diagnostics and candidates again, so a second name from the same module joins the import the first pass wrote. Passes SHALL stop when a pass adds nothing, or after 10 passes. A `dryRun` SHALL compute only the first pass and SHALL list every name with one candidate as "would add", with no write.

#### Scenario: Two names from one module
- **WHEN** `isArray` and `isObject` each have the one candidate `@vue/shared` and the file has no import from it
- **THEN** the file ends with one import from `@vue/shared` that holds both names

### Requirement: Remove unused imports
After the adding passes, the tool SHALL ask each file's server for the action of kind `source.removeUnusedImports` (or a sub-kind, such as `source.removeUnusedImports.ts`) for the whole file, and apply its edit. The removed names SHALL be the identifiers that are in the replaced text but not in the new text, leaving out quoted strings (module paths) and the provider's import keywords. When the server offers no such action and does not list that kind in its capabilities, the file's section SHALL say once that this engine does not remove unused imports. Sorting imports (`source.organizeImports`) SHALL NOT be done.

#### Scenario: Unused after a move
- **WHEN** `componentProps.ts` still imports `capitalize` and `makeMap`, which the moved code used
- **THEN** both imports are removed, and the output lists them as removed

#### Scenario: Indent kept (ts-ls)
- **WHEN** a file imports with a 2-space multi-line block and one name in it is unused, or one name is added to it
- **THEN** the block keeps its 2-space indent

#### Scenario: Python
- **WHEN** a Python file with an unused import is named and `basedpyright` serves it
- **THEN** the import stays, and the section says that `basedpyright` does not remove unused imports

### Requirement: Write, rollback and sync
Each pass SHALL be planned in memory from the server's snapshot of each file, with the version check of `lsp_rename` (a file that changed while the edit was computed refuses the call). It SHALL be written with the pre-write guard and the atomic write of `lsp_rename`, keeping BOM, line endings and file mode; the write SHALL NOT be cancellable. After each write, every edited file SHALL be announced (`workspace/didChangeWatchedFiles`, changed) and synced. If a pass fails (or the call is cancelled or times out) after an earlier pass was written, the tool SHALL restore every file to its text before the call (guarded against changes by others: a file changed since this call wrote it is kept and named as not undone), and the result SHALL be an error that names the failing file. A failed sync SHALL NOT undo a write: the answer SHALL add one note to run `lsp_diagnostics`.

#### Scenario: Concurrent edit
- **WHEN** a named file changes on disk after its edit was computed and before the write
- **THEN** nothing of that pass is written, earlier passes are undone, and the result names the file

#### Scenario: Dry run
- **WHEN** `dryRun` is true
- **THEN** no file, mtime or server document changes, and the first line says `dry run, nothing written`

### Requirement: Output format
The first line SHALL be `Fixed imports in N file(s) (applied)`, or `Would fix imports in N file(s) (dry run, nothing written)`, where N counts files with a change. Then one section per named file, in path order, with the path relative to the root on its own line and, indented, only the lines that apply:
- `added: <name> (<module>), ...` (`would add:` for a dry run);
- `removed unused: <name>, ...` (`would remove unused:`);
- `several candidates, not added (write the import you want):` then one line per name: `<name> (line L): <module>, <module>, ...`, at most 4 modules and `+K more`, at most 20 names and `+K more names`;
- `errors left: E (lsp_diagnostics lists them)`, from the last diagnostics read, when E > 0;
- a not-supported line from the support check or the remove step;
- `no import changes` when nothing else applies.
Names SHALL be in source order. Notes SHALL come last. Golden tests SHALL lock the format.

#### Scenario: Applied
- **WHEN** one file gets `Data` and `PropOptions` added and `toRaw` has three candidates
- **THEN** the output is
  ```
  Fixed imports in 1 file (applied)
  src/validation.ts
    added: Data (./component), PropOptions (./componentProps)
    several candidates, not added (write the import you want):
      toRaw (line 32): @vue/reactivity, @vue/runtime-dom, ../../reactivity/src/reactive
    errors left: 1 (lsp_diagnostics lists them)
  ```

#### Scenario: Nothing to do
- **WHEN** a named file has no missing and no unused import
- **THEN** its section says `no import changes`, and the file is not written

### Requirement: Import fixes on a TS 6 workspace
On a workspace whose TypeScript is below 7, `lsp_fix_imports` SHALL take the errors and the code actions of a call from the same server that answers `lsp_diagnostics` there (`typescript-language-server` with the workspace TypeScript), never from tsgo, so it adds imports only for errors the project's own `tsc` reports.

#### Scenario: Served by the ts-ls server
- **WHEN** `lsp_fix_imports` runs on a TS 6 workspace that tsgo serves
- **THEN** the imports are added and removed with the file's 2-space indent, and `groot_status` lists `typescript-language-server · diagnostics` with the fixed files open

### Requirement: Import style on tsgo
Before tsgo's code actions for a file, groot SHALL tell tsgo the style of that file: its indent and whether its import lines end with semicolons. An added or removed import SHALL keep that style.

#### Scenario: Two styles in one call
- **WHEN** `lsp_fix_imports` adds and removes imports on a TS 7 workspace in a 2-space file without semicolons and in a 4-space file with semicolons
- **THEN** each file keeps its indent and its semicolon style

#### Scenario: Parallel calls
- **WHEN** several `lsp_fix_imports` calls on files with different styles run at the same time on one tsgo server
- **THEN** the style notice and the code-action request of one file run one at a time per server, so each file keeps its own style
