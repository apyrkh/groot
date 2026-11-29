## Context

The read tools run `ctx.server(file)`: sync one file, wait for readiness. The `DocumentStore` keeps text, BOM, version, mtime and size of every open document and sends `didChange` when the disk changed. `core/dependents` opens one file per dependent project. The runtime adapter can read but not write. See proposal.md for the why, A5 "Rename safety" for the rules.

## Goals / Non-Goals

**Goals:** a correct cross-package rename; nothing written when the disk changed under us; all-or-nothing writes as far as the file system allows; compact output.
**Non-Goals:** resource operations (file rename), `codeAction`, undo, a lock against other writers (a race after the last guard check is possible and documented).

## Decisions

- **Flow.** `locate` (syncs the target) → `openDependents` (skipped when the server already hit its readiness cap) → `definition` (start at the declaration, see below) → `prepareRename` when `caps.prepareRename` → `textDocument/rename` → validate and group the `WorkspaceEdit` → snapshot → compute texts → guard → write → sync.
- **Snapshot is taken from the store, not from a fresh sync.** Every `sync` refreshes all open documents, so after `locate` and `openDependents` the open files match the disk and the server computed the edit on exactly that text. `ServerHandle.snapshot(path)` returns the store's entry (text, BOM, mtime, size) without refreshing. A file in the edit that is not open yet (the server read it itself) is synced (opened) first. A fresh sync of an already open file would hide a concurrent edit, so it is not used.
- **Range check for files the server read itself.** For such a file there is no earlier snapshot. Each edit range must still cover the old name on the current text; if not, the file changed, abort. Open files rely on the guard below.
- **Guard.** Right before the writes, stat and read every file again: mtime and size must equal the snapshot and the content must equal it (a cheap stand-in for a hash; one read per file). Any difference aborts with the file name and nothing written. The stat is repeated for each file just before its own rename into place.
- **Write.** Phase 1: write every new content to `<dir>/.groot-rename-<pid>-<n>.tmp` with the original mode. Phase 2: rename each temp over its file. On a failure in either phase: remove temps and restore files already replaced by writing their old content the same way (temp + rename). A restore first checks the file is still what we wrote; if not, or if it fails, the message names the file. Temp files live in the same directory so `rename` is atomic.
- **Text.** Edits are applied from the end on the snapshot text (LSP line rules: LF, CRLF, CR; UTF-16 columns). Identical duplicate edits are dropped; overlapping edits abort. The BOM is added back; `\n` in a new text becomes the file's line ending. The paths are realpaths, so a symlink is never replaced by a file: the write goes through to its target (the link stays), and a target outside the root is refused.
- **Safety rules for paths.** Edits outside the realpath root, or in a path segment `.git` or one of the provider's `ignoredDirs` (`node_modules`, `dist`, `build`, ...), abort the whole rename. Resource operations in `documentChanges` (`create`, `rename`, `delete`) abort with a message that names the operation.
- **Start at the declaration.** The TS engines keep the default "prefix and suffix" rename text, so `{ label }` becomes `{ label: title }` and a re-export keeps its public name. From a use site of an imported symbol, TS then renames only the local binding (`add as plus`). So the tool asks `textDocument/definition` first and starts the rename there when the definition is a workspace source file (not ignored) and has the same name. An aliased import (`add as sum`) has a different name at the definition, so a rename of `sum` stays local, which is right. Generic LSP, so it lives in the tool, not in the provider.
- **Cancel.** The tool checks the abort signal right before the write; once the write starts it runs to the end, so a "cancelled" answer never hides a written rename.
- **Parallel sync.** The versions of all open documents are recorded right before `textDocument/rename`; a file of the edit whose store version changed after that aborts the rename (a parallel call synced newer text than the edit was made for).
- **Dependents cap.** When `openDependents` hit its cap, the rename still runs and adds a note that uses in projects that were not loaded may be missed.
- **Encoding.** The guard refuses a file whose UTF-8 byte length differs from its size on disk (invalid UTF-8 decodes to U+FFFD; writing the text back would change other bytes).
- **Warming.** If readiness hit its cap, a real rename is refused (the edit could be incomplete); `dryRun` still runs and shows the warming note.
- **Sync after write.** `handle.sync(path)` for each written file: the store sees the new disk state, bumps the version and sends one full-text `didChange`. The diagnostics are not awaited (no cost for the caller; the next `lsp_diagnostics` is fresh by its own rules).
- **Runtime adapter.** New `writeFile(path, text, mode?)` (sets the mode exactly, also under a umask), `rename(from, to)` and `remove(path)`; `FileStat.mode`. Everything else (edit math, guard, rollback) is in `core/` and testable with a wrapped runtime.
- **Output.** `Renamed old → new: N edits in M files (applied)` and one line per file with `line:col` positions of the old text; `dryRun` is `Would rename ...` with `(dry run, nothing written)`. Caps: 30 files, 8 positions per file, each cut says how many are left. Edits whose text is more than the new name (`plus as add` in a named re-export, `label: title` in a shorthand) are listed in one `(old name kept at ...)` line, because code that uses the old name there is not renamed. No source snippets (token budget; the positions are enough to look at).
- **New name check.** The tool checks: not empty, no whitespace, not the same as the old name. Then the provider's optional `validateNewName(name, oldName)` runs (TS: a legal identifier, not a reserved word; a private `#name` must stay a `#name`), because ts-ls accepts any text. The server's own refusal is returned as is.
- **Layout.** `src/core/workspace-edit.ts` (parse, validate, apply to text; pure), `src/core/write-files.ts` (guard, write, rollback; runtime only), `src/tools/rename.ts`, `src/tools/format/rename.ts` (pure).

## Risks / Trade-offs

- [A writer changes a file after the last guard check and before our rename] → the window is a few milliseconds; the per-file stat just before its rename shrinks it. No lock exists on a normal file system. Documented, not solved.
- [The server computes the edit on a file that groot has not open and that is edited right after] → the range check catches most cases; a change that keeps the old name at the same place is harmless.
- [vtsls mishandles full-text `didChange` without a range] → known from `lsp-diagnostics`; the default engine ts-ls is not affected. Not fixed here (not trivial: needs a ranged change for a server that has incremental sync).
- [A rename touches a file under an ignored dir, for example a built `.d.ts`] → refused with the path; the agent can rename by hand or rebuild first. A real source folder named `build` or `dist` is refused too (a safe failure, never a wrong write); using the tsconfig `outDir` is a later refinement.
- [A file with hard links or without the owner write bit] → refused before any write (a replace would split the links or drop the protection). Owner, group and xattrs of a replaced file follow the groot process; documented.
- [A named re-export keeps the old public name] → the TS prefix/suffix text writes `export { plus as add }`; users of the barrel keep `add`. The code stays valid and the output names the place, so the agent can rename there next. Turning the preference off would rename through, but it breaks shorthand properties (worse: broken code).
- [Windows] → not a v0.1 target (paths are POSIX in `core/paths`, CI is Linux). Node `fs.rename` replaces an existing file there too; a file held open by another process fails the rename, and the rollback runs.
- [A parallel groot call syncs a file between the server's edit and the snapshot] → the version check aborts; for a file the server read itself, every edit must still cover the old name.

## Decisions without the user

- SCOPE/LOCKED CHANGE: A5 "Rename safety" step 4 says the guard compares `mtimeMs` and `size`. groot also compares the file content with the snapshot (a cheap stand-in for a hash, one read per file), because the same size and a restored mtime (`cp -p`, `rsync -t`) would pass a stat-only check. Reason: the stat check alone is the weak point of "a concurrent edit aborts with nothing written".
- (Review, replaces the build's second SCOPE/LOCKED CHANGE.) The build turned off the TS "prefix and suffix" rename text to stop `add as plus` aliases on a use-site rename. The review found that this breaks shorthand properties: renaming `label` in `return { label }` gave `{ title }` and a TS2339 error at the users of `.label`. Now the preference is on (explicit `true` for ts-ls and vtsls) and the tool starts the rename at the declaration (see "Start at the declaration"). No locked decision is changed; read tools and diagnostics never used this preference.
- A new optional provider method `validateNewName` (TS: a legal identifier, not a reserved word). Reason: ts-ls accepts any text such as `1bad` and would write broken code. The language rule lives in the provider.
- Every edit must replace exactly the old symbol text (from `prepareRename` placeholder or range). This refuses the module-path "rename" that ts-ls offers on the string in `from "./math"` (it would rewrite the import path), and it is the stale-range check for files the server read itself. Old name for engines without `prepareRename` is the resolved identifier.
- Edits under `.git` or any `ignoredDirs` of the provider (`node_modules`, `dist`, `build`, `coverage`) are refused, not only `node_modules`.
- Output lists `line:col` positions of the old text, no source snippets (the A2 sample shows only lines; the brief asked for a few sample lines, positions are the cheaper answer).
- vtsls full-text `didChange` bug: not fixed (not trivial), the default engine is unaffected.
- Real-engine tests inject the concurrent edit and the write failure by wrapping the runtime (`stat` after the edit URIs are parsed, `rename` call count).
- (Review) Ignored dirs: keep the provider's `ignoredDirs` plus `.git` for refusing edits (the same list the dependents scan uses). A refusal is a safe failure with the path in the message; a tsconfig `outDir` check is a later refinement.
- (Review) Symlinks: write through to the realpath target, never replace the link; a target outside the root is refused by the root check.
- (Review) A file that is not valid UTF-8 is refused before any write.
- (Review) The runtime `writeFile` creates a file with the given mode (never wider) before `chmod`, so a private file is never readable by others for a moment.
- (Review) Read-only (no owner write bit) and hard-linked files are refused before any write.
- (Review) `prepareRename`: the old name is the source text of the returned range; the placeholder is only a fallback (it can be a display name).
- (Review) A capped dependents scan does not block the rename; it adds a note (refusing would make rename unusable in large monorepos).
- (Review) Reserved words stay refused as new names, also for members (`delete` as a method name): a rare false refusal is safer than broken code.
