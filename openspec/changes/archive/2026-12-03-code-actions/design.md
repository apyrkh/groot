## Context

- `lsp_rename` and `lsp_move_file` already have the parts an import fix needs: `parseWorkspaceEdit` (root, ignored dirs, overlaps, `documentChanges` first), the plan from snapshots with version checks, `writeFiles` (guard, atomic write, rollback), the changed-file events and the sync after a write.
- groot does not declare `textDocument.codeAction` in its client capabilities, and `parseCapabilities` ignores `codeActionProvider`. Without the client capability, ts-ls answers with commands, not edits.
- `handle.diagnostics(path)` gives fresh diagnostics for push and pull servers (`lsp_diagnostics` uses it).
- Budgets now: guide 263 of 270 tokens; instructions block 143 of 150; tool schemas under 1,800.

### Spike S12 (2026-12-03): what the servers offer

`spikes/s12-code-actions.ts` (tiny fixtures) and `spikes/s12-code-actions-vue.ts` (a real code move in `vuejs/core`, no install needed). Raw results in `spikes/results/s12-code-actions*.json`.

- **typescript-language-server 6.1.0** (TS 6.0.3): kinds `quickfix`, `source.addMissingImports.ts`, `source.removeUnusedImports.ts`, `source.organizeImports.ts`, `source.sortImports.ts`, `source.removeUnused.ts`, `source.fixAll.ts`. A request with `only: ["source.removeUnusedImports"]` gets the `.ts` sub-kind, but ts-ls also returns quickfix actions for the passed diagnostics, whatever `only` says. Import quick fixes: title `Add import from "<module>"`, one per module, with an `edit` (and a `_typescript.applyCodeActionCommand` command that is not needed). `source.organizeImports` does not remove unused imports while the file has errors (`skipDestructiveCodeActions`); `source.removeUnusedImports` does.
- **tsgo** (TypeScript 7.0.2): kinds `quickfix`, `source.organizeImports`, `source.removeUnusedImports`, `source.sortImports`, `source.fixAll`. No `addMissingImports` kind. Same import quick fix titles and edits as ts-ls. `source.fixAll` adds imports **and other fixes** (in vue it also added `: void` to a function).
- **basedpyright 1.40.2**: kinds `quickfix`, `source.organizeImports` (empty answer). Import quick fix titles `from <module> import <name>`, one per module; no remove-unused action (only "add `# pyright: ignore`" quick fixes).
- **jdtls 1.63.0**: `source.organizeImports` adds the unique imports and removes unused ones, and skips an ambiguous class. Per-name quick fixes `Import 'X' (<package>)`, each edit rewrites the whole import block (so two cannot be merged). It also sorts.
- **Ambiguity in a real repo** (vue, 15 missing names in the new file after the move): only `Data` and `PropOptions` had one candidate (and `validateProps` in the old file); `PropConstructor` had none (not exported at the spike; the A/B setup exports it). The rest had 2 to 10, because every package re-exports through barrels (`@vue/runtime-dom` re-exports all of `@vue/runtime-core`, `@vue/reactivity` and `@vue/shared`). The servers' "add all" picks are wrong for this repo: ts-ls picked `@vue/runtime-core` (the package itself) for `Prop` and `ComponentInternalInstance`; tsgo picked `@vue/runtime-dom` for `camelize` and `capitalize` (a dependency runtime-core must not have). `warn` has four real declarations (runtime-core, reactivity, compiler-sfc, the index wrapper). So "pick the server's first" is not safe.
- **Style:** ts-ls kept the file's quote and semicolon style; tsgo wrote semicolons and re-indented the whole import block in `removeUnusedImports` (vue uses no semicolons). It still compiles; a formatter fixes it.

## Goals / Non-Goals

**Goals:**
- One call per set of files: the server's sure imports added, unused ones removed, and a short list of the names where the agent must choose, with the modules to choose from.
- Never write an import the server was not sure of.

**Non-Goals:**
- Sorting or grouping imports (`organizeImports`, `sortImports`): dropped by the product owner (see below).
- Any other code action: quick fixes, `fixAll`, refactors.
- Choosing among candidates (by distance, by existing imports, by the file's neighbors).
- Fixing import paths that point to a wrong module (a moved symbol): no server offers that as an import fix.
- Java (jdtls needs its own title rule and one name per pass; see Decision 6).

## Decisions

### 1. Tool: `lsp_fix_imports(files, dryRun)`

- Name `lsp_fix_imports`: says what it does for the agent; `lsp_` because it edits through the server, like `lsp_rename`. Not `lsp_code_action`: no general tool.
- `files` like `lsp_diagnostics` (`string[]`, 1 to 20, "Absolute or workspace-relative"), so the agent can pass the files it just changed. `dryRun` like `lsp_rename`.
- Description: "Add missing and remove unused imports in files, write to disk." Not `alwaysLoad`.
- Readiness `project` (candidates need the project loaded). No dependents step: the edits stay in the named files.

### 2. Missing names from diagnostics, candidates from quick fixes

- Name = the source text of an error diagnostic whose range is one identifier on one line. No diagnostic codes or messages are read, so no language rule in the tool.
- One `textDocument/codeAction` per name, `only: ["quickfix"]`, the first diagnostic of that name in the context.
- New optional `LanguageProvider.importFixModule?(title: string): string | undefined`: the module of a single import fix, or undefined. TS (both engines): `Add import from "<m>"` and `Update import from "<m>"`; Python: `from <m> import <name>` and `import <m>`. "Add all missing imports" does not match. Language details stay in the provider.
- Only the action's `edit` is used; resolve when there is no edit and the server can resolve; never `workspace/executeCommand`.

Alternative: the server's "add all missing imports" (`source.addMissingImports.ts`, or `source.fixAll` on tsgo). Rejected: it picks a module for every ambiguous name with no word (S12), and on tsgo it also makes non-import fixes.

### 3. Ambiguity rule: two or more candidates → not added, listed

- The tool does not pick, not even when all candidates are re-exports of one declaration: groot cannot tell that from the titles, and S12 shows that even then the path matters (a self-import or a wrong package compiles but is wrong).
- The list gives the name, the line of its first use and up to 4 modules in the server's order, `+K more`; up to 20 names per file (built: vue has 12; with 10 the last two hid behind `+2 more names`). The agent writes the import it wants (one Edit), then may call again.
- Alternatives: pick the server's first and say so (rejected: S12 shows wrong first picks that compile); count declarations with `workspace/symbol` (rejected: misses library modules, and still does not choose the path).

### 4. Passes on disk

- Per pass and file: the one-candidate names, at most one name per module, edits that neither overlap nor start at the same place (built: two new import lines inserted at one place went in between each other's blank lines on vue; one per pass lets the server place the second next to the first). Then write, announce, sync, and read diagnostics again. A second name from the same module then comes as `Update import from`, and joins the same import line.
- Why on disk and not in memory: the server must see the new text to compute the next edit; groot's documents follow the disk, and a text that is only in the server would leak into parallel calls.
- At most 10 passes (built: 5 would cap a file at 5 new modules). A failed later pass restores the text before the call (guarded), so the call is all or nothing.
- `dryRun`: the first pass only, nothing written; every one-candidate name is shown as "would add" (its module is known from pass 1).

### 5. Remove unused: one source action per file, after the adds

- `only: ["source.removeUnusedImports"]`, keep the first action whose kind is that or a sub-kind (ts-ls returns other kinds too). After the adds, so a just-added import is used.
- Removed names: identifiers in the replaced ranges minus identifiers in the new text (works for any language; keywords like `import` and `from` stay on both sides).
- No action and the kind not listed → one line: `<engine> does not remove unused imports`.

### 6. Per language

- TypeScript: ts-ls and tsgo, same titles and kinds; works on both, so `tsgo-default` (item 4) changes nothing here.
- Python: basedpyright adds; remove is not offered and the output says so. pyright: no import quick fixes (the provider rule matches none), so names stay as errors left.
- Java: no provider rule, so the section says not supported. It would need a Java title rule and one name per pass (each jdtls edit rewrites the import block). The D7 rule: Java only with no Java-specific work.

### 7. Output (pure formatter, golden tests)

````
Fixed imports in 2 files (applied)
packages/runtime-core/src/componentProps.ts
  added: validateProps (./componentPropsValidation)
  removed unused: capitalize, isSymbol, makeMap, shallowReadonly, toRawType
packages/runtime-core/src/componentPropsValidation.ts
  added: Data (./component), PropOptions (./componentProps)
  several candidates, not added (write the import you want):
    toRaw (line 32): @vue/reactivity, @vue/runtime-dom, @vue/runtime-test, @vue/vue, +5 more
    warn (line 86): ./warning, @vue/runtime-dom, @vue/runtime-test, @vue/vue, +6 more
  errors left: 1 (lsp_diagnostics lists them)
````

- By name, not by position: the agent needs to know what was imported from where; positions add nothing here.
- Notes (warming, failed sync, cancel during the write) last, as in `lsp_rename`.

### 8. Measure: A/B task `vue-fix-imports`

- Repo: `vuejs/core` at `ce70d74e973e9a0e48af3d828955d592a0dfb979` (2026-12-03). Medium: 239 non-test source files under `packages/`, one root `tsconfig.json` with `paths` (`@vue/*` → `packages/*/src`), a barrel per package, `noUnusedLocals: true`. A new repo for the harness: none of hono, tse, click or mockito has working path aliases (tse's `@site/*` website does not type-check at its pin).
- Starting state (setup commit): `componentProps.ts` from `function getType` to the end moves to `componentPropsValidation.ts`; `validateProps` and `PropConstructor` get `export`; no import changes. Then `pnpm check` fails: 15 names missing in the new file (5 modules), 1 in the old file, 5 unused imports in the old file.
- Prompt and check: see the `benchmark` spec. The check also blocks wrong modules (only `@vue/shared`, `@vue/reactivity` and `./...` inside runtime-core), so a wrong guess that compiles still fails.
- Arms `plain` and `plain+groot+instr`, 5 repeats, `sonnet`, Claude Code, campaign `imports` (cap about $1.50, per run $0.50). Spend needs the user's OK.
- Report: groot use rate; then turns, tool calls, tokens, $, wall time; pass rate as a guard. Reading fixed in advance: a gain is 2 turns or 15% fewer tokens or $ at an equal or better pass rate; otherwise the README claims nothing for `lsp_fix_imports`.
- Expectation, honestly: on this task groot adds 4 names (with `PropConstructor`) and removes 5; the agent still writes 3 to 4 import lines, for 12 names. The gain may be small. It is the target case (aliases and barrels), so it is the fair test.

## Decisions without the user

- Tool name `lsp_fix_imports`, args `files` and `dryRun` only.
- Ambiguity: two or more candidates → never written, listed with up to 4 modules; no ranking, no pick.
- No server "add all" or `fixAll` action; per-name quick fixes only.
- Passes on disk, max 10, at most one name per module and per place per pass; all or nothing across passes.
- Remove unused after the adds; removed names by identifier diff, leaving out quoted strings and the provider's `importKeywords` (review fix: a file's last import listed `import` and `from` as names).
- One optional provider field `importFixModule` (TS and Python set it); no engine field (ts-ls and tsgo share titles).
- Java not supported in this item (needs Java-specific rules).
- Output by name, not by position.
- ts-ls gets each file's indent unit through its own `formattingOptions` request (detected in the TS provider from the file text; no formatter, no editorconfig or prettier files).
- A/B repo `vuejs/core` (new pinned repo), task `vue-fix-imports`, check that blocks wrong modules.
- Budgets kept (guide 270, instructions block 150): the new lines fit after tightening other lines without losing meaning ("grep needs extra reads and can drop lines", "lists text mentions left", "When groot tools are present"). Guide 270 of 270, block 150 of 150. No raise.
- Spike name S12 (S9 is `tsgo-default`, S10 the Python move spike, S11 the move-symbol spike); scripts and results committed under `spikes/` like S8, with local paths replaced.

## Build findings (2026-12-03)

- **vue task, ts-ls** (the default engine there, TS 6.0.3; `fix.tmp` run on a copy after the setup commit): one call, about 2.4 s. Added `validateProps` (old file), `Data`, `PropOptions`, `PropConstructor` (new file); removed the 5 unused imports; listed 12 names with several candidates; 17 errors left (all from the listed names). The dry run gives the same lists (2.3 s).
- **Re-indent on ts-ls, fixed:** ts-ls's `removeUnusedImports` re-indented the import block it rewrites to 4 spaces (vue uses 2), and one A/B agent spent a turn on `prettier`. Cause: ts-ls asks the client for `formattingOptions` per file (`workspace/configuration` with a `scopeUri`), groot answered `null`, so tsserver used its default indent of 4. Fix: the ts-ls engine answers that item with the file's own indent unit (`src/providers/ts/format.ts`: tabs, or the smallest space indent of 2 or more; JSDoc lines skipped), and `EngineSetup.configuration` now gets the `scopeUri`. A real-server test proves a 2-space multi-line import stays 2-space after an add and after remove-unused (it fails without the fix). Quotes and semicolons already follow the file on ts-ls (`quotePreference: auto`, tsserver's semicolon detection); a new import in a file with no import uses double quotes. TS drops the trailing comma of a rewritten multi-line import; that is tsserver's printer, not an option.
- **tsgo style, not fixed:** tsgo asks for formatting settings per workspace only (`js/ts`, `typescript`, `javascript`, `editor`, no `scopeUri`), so groot cannot give it a per-file indent; its rewrite uses 4 spaces and adds semicolons. A workspace-wide guess is not a small, safe change. tsgo is the default only on TS 7 workspaces today; recorded for `tsgo-default`. Checked in review (TS 7.0.2): tsgo does honour a workspace answer `typescript.format` (or `js/ts.format`) `{ indentSize, tabSize, convertTabsToSpaces }` (2-space blocks kept), and semicolons need `semicolons: "remove"`; but it asks once at start, before any file is named, so the answer would be a workspace-wide style guess (or a `didChangeConfiguration` per call). Not built.
- **Odd candidates:** ts-ls lists `node:console` for `warn` and `node:util` for `isArray` (Node globals in the program). They only show in the list; nothing is written for those names.
- **tsgo forced on vue** (`GROOT_TS_ENGINE=tsgo` on a TS 6 workspace, not a default setup): it removed the unused imports, but gave no single-candidate names and listed `.js` subpaths (`@vue/shared/src/index.js`), and its rewrite adds semicolons. On the TS 7 fixture (tsgo's default case) it matches ts-ls (`fix-imports-tsgo` golden). Left for `tsgo-default`, which decides tsgo on TS 6 workspaces.
- **Harness:** `makeCopy` now copies the real folder of a clone. A worktree that links the main cache (`spikes/.cache/vue` → the main checkout's clone) otherwise copied the link, and the setup commit landed in the shared clone (found and reset at once).

- **A/B result** (`imports` campaign, 10 runs, $0.85): groot used in 5/5 runs, one call each; pass 5/5 in both arms (after the check fix below); median $0.08 to 0.08, turns 7 to 8, tokens 133k to 139k. The gain rule is not met: no README claim. Details in `docs/BENCHMARKS.md` "Import fixes".
- **Check bug found in the run:** the import strip of the check dropped the comments before the first import (its leading trivia), so three correct groot runs failed. Fixed (strip from the import itself, ignore blank lines); the three stored diffs re-checked and passed. The campaign stopped once because the check file changed during the run; the last two runs ran after the fix was committed.

## Risks / Trade-offs

- [In barrel-heavy repos most names have several candidates, so the tool adds few] → it still lists the modules (the search the agent would do by hand) and removes unused imports; the A/B shows whether that is worth a call. A follow-up rule (prefer a module the file already imports, the `Update import from` titles) can come only if transcripts ask for it.
- [Passes cost one diagnostics wait each] → at most 5; tsgo pulls in milliseconds; on ts-ls a pass waits for push diagnostics (about 1-2 s on vue).
- [tsgo rewrites the import block style (semicolons, indent)] → it compiles; the output does not hide it, the agent's formatter fixes it. Not groot's to change.
- [Removed names come from a word diff: words of a dropped module path can show up in the list] → cosmetic; the edit itself is the server's.
- [Remove unused on a file with syntax errors may remove too much] → only on the agent's named files, all or nothing, shown by name; ts-ls's own organize guard does not apply to this kind.
- [A server answers `only` with other kinds] → the tool filters by kind and by the provider's title rule.
- [Candidates from projects that are not loaded are missing] → a name with no candidate counts as an error left; `lsp_diagnostics` shows it.

## Decisions by the product owner (2026-12-03)

- Sorting (`organizeImports`) is dropped from this item: spike S12 shows it rewrites import blocks the agent did not touch, in the server's style.
- Budgets: first fit the new lines into the current guide and instructions budgets by tightening the existing lines; raise a budget only if that fails, by the smallest step.
- The paid A/B run (10 runs, `sonnet`, about $1.50) and the pinned `vuejs/core` clone are approved. The README claims the tool only if the gain rule (Decision 8) is met; the tool ships either way.
