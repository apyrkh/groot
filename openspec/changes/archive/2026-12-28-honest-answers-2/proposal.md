# Proposal

## Why

An agent deletes, moves and rewrites code because groot said "no references found". Three reviews of 0.14.0 found answers of reading commands that are incomplete and do not say so. After this change, an answer with no note is complete as far as groot can know, and an incomplete answer says so in one short line.

## What Changes

- **Uses under another name are found.** `refs`, `brief` and `impl` follow a default export and a renamed export (`export { a as b }`, `export { default as X }`) into packages that are not loaded. `impl` also follows types in between (`class C implements Sub`, where `Sub extends Shape`).
- **`mv` finds importers by package name, `paths` key or folder** in projects that are not loaded.
- **One set of notes for all commands.** `brief` and `impl` print what `refs` prints: projects not searched, the 50,000-file limit, unread files, a request that failed, a server that is still loading. A name lookup on a server that is still loading no longer says flatly "no symbol named".
- **An engine switch is invisible.** In a repo that mixes TypeScript 6 and 7 configs the command repeats itself once on the other engine. Today it fails on every run.
- **Code in tracked folders named `build`, `dist` or `coverage` counts as source** when git keeps it and a project config includes it. Build output stays out. Files that are neither get a note when they hold the name.
- **Outside git, the root is the workspace root** (`workspaces` in `package.json`, `pnpm-workspace.yaml`). Without one, a note says so when a project config lies above the current folder.
- **UTF-16 files are read; files that cannot be read are named** in `refs`, `brief`, `impl` and `grep`.
- **"Still loading" is not added for the default engine.** The probe shows that its answers are complete without the wait, so the note would be false. The spec now says this.

The broken scanners of `outline --exports` (item 3h) are the change `source-scanner`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `read-tools`: uses under another name, implementations through other types, notes for an incomplete answer.
- `symbol-brief`: the same notes.
- `rename`: a symbol that is exported under another name; edits in source under a build folder.
- `file-move`: the same rule for build folders; importers that do not name the file.
- `workspace-symbol`: which folders are left out.
- `shell-command`: name lookup that may be incomplete, workspace root, unread files in `grep`.
- `lsp-lifecycle`: readiness of a pull engine, the tree scan and build folders.
- `tool-core`: repeat after an engine switch, UTF-16 text.
- `ts-provider`: source, output or unknown in a build folder.

## Impact

- Code: `src/core/` (`dependents.ts`, `notes.ts`, `tool-core.ts`, `workspace.ts`), `src/tools/` (`ref-search.ts`, `references.ts`, `symbol-brief.ts`, `definition.ts`, `workspace-symbol.ts`, `rename.ts`, `move-file.ts`), `src/shell/` (`shell.ts`, `grep.ts`), `src/lsp/` (a counter of engine switches), `src/providers/ts/` (`owners.ts`, one new file for export names), `src/runtime/node.ts`.
- Answers: more references, more matches from build folders with source, new notes. A normal answer keeps its text.
- No new dependency, no new flag, no new environment variable.
- Comes after `safe-writes`: it uses its 8 MB limit and its list of unread files.
