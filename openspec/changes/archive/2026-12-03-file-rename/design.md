## Context

- `lsp_rename` (`src/tools/rename.ts`) already has the parts a file move needs: `parseWorkspaceEdit` (root, ignored dirs, overlaps, `documentChanges` first, file renames under `fileRenames`), `plan()` with snapshots and version checks, `writeFiles` (guard, atomic write, `moveTo`, old path removed last, rollback), the sync after a moved file (`didChangeWatchedFiles` + `sync`), `findMentions` and `formatRename`.
- `writeFiles` does not create folders. The runtime adapter has no `mkdir`.
- `findMentions` takes one identifier and builds a whole-word regex; it skips edits by exact start position.
- Client capabilities (`server-supervisor.ts`) do not declare `workspace.fileOperations`. `parseCapabilities` ignores `workspace`.
- Budgets now: tool schemas 1,181 of 1,800 tokens; guide 241 of 250; instructions block 119 of 150.

### Spike S8 (2026-12-03): who answers `workspace/willRenameFiles`

`spikes/s8-file-rename.ts`, results in `spikes/results/s8-file-rename.json`. Tiny fixtures; client declares `workspace.fileOperations { willRename, didRename }`. No server registered file operations dynamically; all that support it declare it in `initialize`. None declares `didRename`.

- **typescript-language-server 6.1.0** (TS 6.0.3): declares `willRename` for `**/*.{ts,js,jsx,tsx,mjs,mts,cjs,cts}` files and `**` folders. Move to another folder, rename in place and folder rename: all import paths right (`./util/math` → `./lib/sum`, `../util/math` → `../lib/sum`, `export *` too). A comment `// see util/math` is left. No importers: empty edit object.
- **tsgo** (TypeScript 7.0.2): declares `willRename` for `**/*.{ts,tsx,js,jsx,cts,cjs,mts,mjs,json}`. Same edits as ts-ls. No importers: `null`.
- **basedpyright 1.40.2**: declares `willRename` for `**/*`. Rename in the same folder: right for absolute imports, `from pkg.util import mathx`, `mathx.add` uses and `from .mathx`; it misses the parent-relative `from ..util.mathx` in another package. Move to another folder: **wrong** — it renames only the last name (`pkg.util.mathx` → `pkg.util.summ` for a move to `pkg/lib/summ.py`), even when `pkg/lib/__init__.py` exists. No importers: an edit with empty lists.
- **pyright 1.1.414**: no `fileOperations`; the request fails with `Unhandled method workspace/willRenameFiles`.
- **jdtls 1.63.0**: declares `willRename` for `**/*.java` files and `**` folders. Move to an existing package: right (`package` line, `import`, fully qualified uses). Move into a folder that does not exist: `null` (so the `package` line would stay wrong). Rename in place: a class rename (one wide edit, as in `lsp_rename`). Folder rename: a right package rename.

## Goals / Non-Goals

**Goals:**
- One call moves or renames a source file and updates its importers, with the `lsp_rename` safety rules and the leftovers list.
- Honest support: say "not supported" or refuse a known-wrong kind of move, never write a known-wrong edit.

**Non-Goals:**
- Folder moves. ts-ls and jdtls answer them, but a folder move writes many files and folders and needs its own rollback; no task asks for it. Later, only if a task or a user asks.
- Several files in one call.
- Editing non-source files (`jsr.json`, `package.json` exports, docs). The server does not edit them; the agent does.
- Classes or symbols inside the file: the file's class rename on jdtls comes from the server, groot adds nothing.
- A fallback that computes import edits without the server.

## Decisions

### 1. Tool: `lsp_move_file(file, newPath, dryRun)`

- Name `lsp_move_file`: one verb for both "move" and "rename a file", next to `lsp_rename` (symbol). `newPath` mirrors `newName`. File-based addressing, no symbol or line.
- Description: "Move or rename a file, update its imports, write to disk." Not `alwaysLoad`: that flag is kept for tools measured to need it (D5 item 1).
- Input checks before any request (spec "Input"). The same provider must claim both paths, so one server serves both.

### 2. Support check

- `ServerCaps` gets `willRenameFiles: boolean` and `didRenameFiles: boolean`, parsed from `capabilities.workspace.fileOperations`. groot does not match the server's glob filters: the provider already claims the file, and every server above covers all its source extensions. (Not worth a glob matcher now.)
- Client capabilities declare `workspace.fileOperations: { willRename: true, didRename: true }`, no dynamic registration, for all engines. This is a new capability only; old requests do not change.
- No `willRenameFiles` → error: `lsp_move_file: <engine> cannot update imports for a file move (no workspace/willRenameFiles). Move the file by hand, then run lsp_diagnostics on the importers.`
- Known-wrong moves: one optional `EngineSetup` hook, `checkFileMove?(input: { from, to, pathKind }): Promise<string | undefined>`. It returns a one-line refusal reason or undefined. The tool has no language rule.
  - basedpyright: refuse when the folder changes: "basedpyright updates imports only for a rename in the same folder. Rename it in place with lsp_move_file, or move it by hand and run lsp_diagnostics."
  - jdtls: refuse a **dry run** into a folder that does not exist (see "Build findings": a real move creates and announces the folder first, so it passes).
  - ts-ls, tsgo: no hook.

### 3. Edit request and checks

- Readiness and dependents as in `lsp_rename`, with the old file name without extension as the word for `openDependents` (it finds importers by that word, so their projects load). Same `not searched` refusal and `dryRun` notes.
- `workspace/willRenameFiles` with one `{ oldUri, newUri }`. `null` and an empty edit both mean "nothing to update" (tsgo answers `null`, ts-ls an empty object, basedpyright empty lists).
- `parseWorkspaceEdit` with `fileRenames: false`: any create, rename or delete operation refuses the move. Edits for the new URI of the moved file are mapped to its old path, so both apply to its content (the same merge the rename code does for server-sent renames).
- No "the edit must replace one identifier" check and no wide-edit split: those are symbol-rename rules. Path edits have many forms.

### 4. Order of operations

1. Input checks, support check, engine check.
2. Dependents, readiness, then the request (`dryRun` goes on with notes when warming, like `lsp_rename`; a real move refuses).
3. Plan in memory: snapshots of every edited file and of the moved file; new texts; versions must not have changed.
4. Text mentions scan on the text before the write.
5. `dryRun`: format and return. Nothing on disk changes, no folder is made.
6. Real move, not cancellable:
   1. create the missing folders of `newPath` (remember which ones) — built: this happens before the request, see "Build findings";
   2. `writeFiles`: guard all files; write temp files; replace importers; put the moved file at `newPath` with its edits; remove the old path last;
   3. on any failure: `writeFiles` restores what it replaced and removes `newPath`; the tool then removes the folders it made (deepest first, only if empty). The answer is an error that names the file.
7. Tell the server: close the old path, `didChangeWatchedFiles` (old deleted, new created, edited files changed — see "Build findings"), `workspace/didRenameFiles` only when declared (no spiked server declares it), sync the old path (`didClose`) and the new one (`didOpen`), then sync each edited file (`didChange`). A failure here is logged and gives a note; it does not undo the write (the disk is right, only the server is behind).

The LSP order "willRename, apply edits, then move" is kept: edits and move are one write, and the old path goes last.

### 5. Text mentions

- `findMentions` gets a regex instead of only an identifier. The tool builds it, language-neutral:
  - pure move (same file name): `(?<![\w$])<parent>[./]<stem>(?![\w$])`, for example `util/math`, `util.mathx`, `app.util.MathX`;
  - the file name changes: the stem alone as a whole word (like `lsp_rename`);
  - file at the root: the stem alone.
- Skip a match that lies inside an edit range (not only one that starts at an edit), since a path edit covers the whole string.
- Header `text mentions not updated (...)`, same caps and order as `lsp_rename`.
- Why `/` and `.`: they are the module path separators of every supported language. No other language rule.
- Known gaps, accepted: a sibling import (`./math`, `from .mathx`) is not searched on a pure move; the server edits those. Non-source files are not scanned (the same rule as `lsp_rename`).

### 6. Output (pure formatter, golden tests)

````
Moved src/util/math.ts → src/lib/sum.ts: 3 edits in 3 files (applied)
src/app.ts: 1:22
src/deep/x.ts: 1:22
src/index.ts: 1:16
text mentions not updated (1 line in 1 file):
src/app.ts:2: // see util/math for add
````

- `Would move ... (dry run, nothing written)` for `dryRun`.
- No importers: `Moved a.ts → b.ts: 0 edits (applied)`.
- Positions only, as `lsp_rename`. The moved file's own edits are listed under its old path.
- Shared parts (file list with caps, mentions block) are reused from `format/rename.ts`, not copied.

### 7. Measure: A/B task `hono-move-url`

- Repo: hono, pinned SHA `717dc17` (medium, 293 TS files, already in the harness).
- Move `src/utils/url.ts` to `src/http/url.ts`. 14 importing files in `src/` at 3 depths (`./url`, `./utils/url`, `../../utils/url`), 2 importers in `benchmarks/` outside the build project, and the `jsr.json` export map. Text search for `url` is very noisy.
- Arms `plain` and `plain+groot+instr`, 5 repeats each, `sonnet`. About 10 runs, a cap near $1.50; spend needs the user's OK. Report like `ab-rerun`: groot use rate, then turns, tool calls, tokens, $, wall time; pass rate as a guard.
- No Python or Java A/B task: basedpyright supports only same-folder renames, and Java runs are slow. One TS task answers "does it help" first.

## Decisions by the user (2026-12-03)

- Guide budget 250 → 270 tokens: yes.
- Paid A/B run of `hono-move-url` (about 10 runs, cap about $1.50): yes.
- Python gets only same-folder renames (basedpyright), and there is no Python or Java A/B task: yes.

## Decisions without the user

- Tool name `lsp_move_file`, args `file`, `newPath`, `dryRun`.
- One file per call; no folder moves (servers support them, but the write and rollback grow; no evidence asks for it).
- A support check from server capabilities, no glob filter matching.
- One `EngineSetup.checkFileMove` hook for known-wrong moves (basedpyright across folders, jdtls into a new folder), based on spike S8.
- `null` and empty edits mean "no import to update": the file is still moved.
- Mentions: path pattern `<parent>[./]<stem>`, or the stem when it changes. Non-source files not scanned.
- Guide budget 250 → 270 tokens: the new line costs about 18 tokens, the guide is at 241. The locked positioning allows some tokens for precision. The other option was to drop text from other lines, which the guide spec requires.
- Instructions block gets one `lsp_move_file` line (about 24 tokens, total about 143 of 150).
- Not `alwaysLoad`.
- A/B task on hono, `src/utils/url.ts` → `src/http/url.ts`, check includes `jsr.json` and `benchmarks/`.
- The spike S8 script and results are committed under `spikes/`, as earlier spikes.

## Build findings (2026-12-03, changes to the plan above)

- **jdtls and new folders** (spike S8, extra cases): an empty folder that exists at server start is enough; a folder made later with no file event gets `null`; a folder made later and announced with `didChangeWatchedFiles` (created) works, with no wait. So a real move creates the missing folders and announces them **before** it asks (not in the write step), and removes them again (announced as deleted) when the move is refused or fails. The jdtls hook refuses only a dry run into a new folder: "Run without dryRun: lsp_move_file creates the folder first".
- **No edit, but importers left → refuse.** jdtls answered `null` right after a file rename or move (its model was behind), so groot would have moved the file and left the imports broken. A real move with no edit while the mentions scan finds lines that name the old path now writes nothing and returns those lines with "retry in a moment". tsgo's `null` for a file no one imports still moves.
- **Changed-file events after the write.** After a move, jdtls refused the next refactoring with "Resource ... is out of sync with file system" for an edited importer. groot now sends `didChangeWatchedFiles` with the old path deleted, the new path created and every edited file changed (what a client file watcher sends), and closes the old path first, as `lsp_rename` does. With this, a move and a move back both get full edits on jdtls. `lsp_rename` sends no changed events for its edited files either; a small fix candidate (`fix-rename-watch-events`) if it shows up.
- **hono numbers** (task 7.2, ts-ls): `src/utils/url.ts` has 16 importing source files (14 in `src/`, 4 of them siblings that import `./url`, and 2 in `benchmarks/`), plus `jsr.json`. The first dry run (3.7 s) gave 11 edits in 10 files, 4 mention lines and 7 `not searched` files (test files and benchmarks in other projects). After the dependents were loaded (3 calls in all), the dry run gave all 17 edits in 16 files (0.6 s). A real first call refuses with the `not searched` list, as `lsp_rename` does. Sibling imports (`./url`) are not in the mentions pattern; the server edits them once their project is loaded.

- **A/B result** (`move` campaign, 8 runs): groot was used in 4/4 runs; each needed 2 calls (the first refused with 7 `not searched` files). Pass plain 3/4 (one timeout), groot 4/4; median $0.10 to 0.09, turns 10 to 11, tokens 183k to 198k. No efficiency claim for file moves; the value is safety. A later change could load all dependents before the first refusal for a move (one call instead of two); not done here.

## Risks / Trade-offs

- [basedpyright misses parent-relative imports (`from ..util.mathx`) even in a same-folder rename] → the stem search lists them as text mentions; `lsp_diagnostics` shows them too.
- [ts-ls edits only files in loaded projects] → the dependents step opens one file per project that mentions the old name; the `benchmarks/` imports outside every project show up as mentions.
- [Mentions list is noisy for a common file name (`index`, `utils`) when the name changes] → capped at 10 lines, edited files first; the A/B task records the size.
- [A server update changes behavior (basedpyright fixes moves)] → the engine hook is one place to change; the spike can be run again.
- [jdtls answers `null` for other reasons than a new folder] → a real move then refuses when lines still name the old path (Build findings); it moves only when no line does.
