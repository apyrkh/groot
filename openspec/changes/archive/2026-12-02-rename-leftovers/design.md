## Context

- `lsp_rename` builds `planned.files[].positions` (1-based `line:col` in the text before the rename) in `plan()`, then writes, then calls `formatRename`. `formatRename` is a pure formatter with golden tests; notes go last.
- `openDependents` (`src/core/dependents.ts`) already walks the root with `scanTree(runtime, provider, root)` (provider `ignoredDirs`, provider extensions, 50,000-file walk limit) and reads files with a whole-word regex `(?<![\w$])name(?![\w$])` and a 1 MB size limit. `ToolContext` hands tools `openDependents`, so tools never touch the runtime.
- Evidence (D4):
  - hono: after a TS rename the agent greps for the old name to fix comments, doc examples and test titles.
  - click: `ctx.invoke` is called on an untyped value in 4 places in tests; the server cannot link them, so they stay. The old `invoke` also appears in many `runner.invoke(` calls.
  - In 2 click runs the safety check refused the first call (8 test files mention `invoke`, not loaded yet); the dry run's `not searched` list named the same files.
- CLAUDE.md: language details only in a provider or engine; plain text from pure formatters with golden tests; §1 Target (medium and large repos, no tricks for small outputs).

## Goals / Non-Goals

**Goals:**
- One call tells the agent which mentions of the old name are still there, so it needs no `rg` after the rename.
- Bounded output; deterministic; no new dependency.

**Non-Goals:**
- Classifying mentions (comment, string, test title, untyped call). That needs language knowledge; the list shows the source line and the agent sees what it is.
- Editing those mentions (the tool does not guess).
- Searching non-source files (README, docs, config). Only files the provider claims. Docs in Markdown stay out; the evidence is about comments and tests.
- Changing the safety-check refusal on a common name (see "Decisions by the user").
- New tool arguments, a `leftovers: false` switch, or a provider hook.

## Decisions

### 1. Search: same files, same regex, before the write

`findMentions(runtime, provider, root, oldName, edited, signal)` in `src/core/mentions.ts`:

- Files: `scanTree(...).candidates` (what the provider claims, minus `ignoredDirs`), read with the same size limit. A second walk costs one more `readdir` pass; measured in the tasks (if it is slow on the large benchmark repos, `openDependents` returns its scan and `rename` reuses it).
- Match: the whole-word regex of `dependents.ts`, moved to a small shared helper (`wordRegex(identifier)`), so both agree on "a use of the name".
- Edited places are skipped: a match whose 1-based `line:col` is in `planned.files[].positions` (including `kept`, which has its own note). Edited files are included, since they can hold other mentions.
- It runs on the text before the write, so positions match and no file is read twice for the same state.
- A cancelled call, or a read error on one file, drops that file or the whole list; the rename result is never affected. When the walk limit cut the scan, one note says the list may be incomplete (the existing capped note covers dependents, this one is for the list).

Per line, not per match: a line with two mentions is one entry. Order: lines in files that the rename also edits come first, then the other files; inside each group by path, then line. The list is a pure function of the files and the edits, so output is deterministic.

### 2. Where language details live

None are needed. The search is language-neutral (provider supplies the file set already). The tool does not say "comment", "test" or "untyped": that stays the agent's reading of the line. If a later run shows the list is too noisy for one language, the fix is an optional provider hook, not code in the tool. Not built now (no evidence).

### 3. Output (formatter, golden tests)

Placed after the `(old name kept ...)` line and before the notes:

````
Renamed Context → HonoContext: 14 edits in 6 files (applied)
...
text mentions not renamed (5 lines in 3 files):
src/context.ts:12: // Context is created per request
test/context.test.ts:40: it('Context should ...', () => {
+2 more in 1 file
````

- Cap: 10 lines, 100 characters per line (cut with `…`; when the name is past the cut, the window moves so the name stays in view), leading space trimmed. Total lines and files always counted. Lines from edited files come first (Decision 1), so a few real misses next to edits are not hidden by many lines in unrelated files. These numbers are a first guess to be checked against the hono and click runs; they sit in constants next to `MAX_FILES`.
- Nothing is printed when the count is 0.
- `dryRun` prints the same list.

### 4. Plumbing

`ToolContext.findMentions(handle, identifier, edited)` in `tool-core.ts`, like `openDependents`: the tool never sees the runtime. `rename.ts` calls it after `plan()` and before the write, and passes the result to `formatRename` as plain data (`mentions: { lines, walkCapped }`; the formatter counts lines and files). A file the rename moves is passed with its `moveTo`, so its lines are shown and sorted under the new path.

### 5. Measure (in `ab-rerun`)

Search calls (`rg`, `grep`, `sed`) after a rename: now 7 of 8 hono runs and all click runs. Also the size of the list on those repos and the time added to a rename (measure in task 5.1).

## Decisions without the user

- Line-based, whole-word, source files only, cap 10 lines and 100 characters, shown on dry run too, list placed before the notes, no argument added.
- `findMentions` takes the edited files' text from the planned writes (no second read). On an applied rename, a listed line of an edited file is shown from the text after the write, so the agent can edit it as it is on disk. A file the rename moves is shown at its new path.
- `wordRegex` stays exported from `dependents.ts` (no new module): `mentions.ts` already imports `scanTree` from there.
- The walk-limit case adds one line after the list: `(text search stopped at the walk limit; more mentions may exist)`. Only when there is a list; with no list the existing capped note already covers it.
- A second tree walk is kept: it costs 9 ms on hono and 4 ms on click (task 5.1), so reusing the dependents scan is not worth the extra plumbing.
- Review fix: a long line whose name sits past 100 characters is shown as a window around the name (`…` on the cut sides), so every listed line shows why it is listed.
- The `rename-barrel` golden now lists the 2 lines of `src/user.ts` that still use the kept name `add`. That is the intended output, not a regression.

## Measurements (task 5.1, pinned clones, dry run)

- hono `mergePath` → `joinPaths`: 28 edits in 3 files; 20 lines in 5 files listed (6 in the 2 edited files first: test titles and doc examples; then other files, e.g. `src/client/client.ts`, which has its own `mergePath`). Search alone: 9 ms; whole dry run 553 ms.
- click `Context.invoke` → `run_command`: 10 edits in 4 files; 553 lines in 23 files (`invoke` is also an English word and the name of `Command.invoke` and `CliRunner.invoke`). Search alone: 4 ms.
  - The real misses are `src/click/decorators.py:63` and `tests/test_commands.py:12, 37, 266, 285` (`ctx.invoke(` on untyped values). All are in edited files, so they are in the first group, but they are not in the first 10: the edited group starts with 28 lines of `src/click/core.py`, mostly docstring prose.
  - So on click the list gives the count and the files, not the 4 callers. Possible follow-up (not built, needs the user or `ab-rerun` evidence): inside the edited group, put lines whose match has the same receiver as an edit (`ctx.invoke`, `self.invoke`) first. On click that puts the 5 misses (and 1 `self.invoke` of `Command.invoke`) in the first 10; on hono it changes nothing.

## Decisions by the user

- Source files only (no `.md`, no config). Markdown may come later, only if a run asks for it.
- Ordering under the cap: lines in files that the rename also edits come first, then the rest (each group by path, then line). Reason: on click `invoke` the many `runner.invoke(` lines in other files must not hide the 4 `ctx.invoke` lines next to edits. No language detail is needed.
- The safety-check refusal on a common name (2 click runs lost a call) is not part of this change. A later item only if `ab-rerun` shows it again.

## Open follow-up

- "Same receiver as an edit first" ordering (see Measurements, click): not built. On click `Context.invoke` the list has 553 lines in 23 files, and the 4-5 real misses (`ctx.invoke(` on untyped values) fall outside the first 10 lines, because `src/click/core.py` docstring prose comes first. The ordering would fix click, but it is a one-repo heuristic. Decide it after `ab-rerun` (D5 item 6) shows the need.

## Risks / Trade-offs

- Noise on common names (`get`, `invoke`): bounded by the cap and by the total count; the agent still sees that mentions exist.
- Extra time: one more tree walk and read per rename. Medium repos: expected small (dependents does the same). Checked in task 5.1.
- A mention in a string that is meant to stay (an error message) is listed. The tool shows, it does not decide.
