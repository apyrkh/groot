## Context

The core (`ToolCore.run`, `ctx.server(file)` with `locate`), the dependents scan and the sync store exist. No tool exists. A3 says each tool is `resolve → sync → request → format`, and each formatter is a pure function. Language details stay in providers; tools only speak standard LSP.

## Goals / Non-Goals

**Goals:** three tools, pure formatters, golden tests on both fixtures, schemas from the arg table, a measured readiness decision, warm p50 under 300 ms.
**Non-Goals:** diagnostics, rename, token benchmark, a second language, caching of the dependents scan unless measurements force it.

## Decisions

- **Layout.** `src/tools/{definition,hover,references}.ts` hold the `ToolSpec` and the request. `src/tools/format/*.ts` hold the pure formatters (input: LSP-shaped data plus plain facts such as line texts; output: string). `src/tools/index.ts` exports the table. Formatters import no runtime and no LSP client.
- **`ToolContext` helpers.** `readText(absPath)` (disk read, undefined if missing) and `fromFileUri(uri)`. They wrap the runtime, so tools never touch `Bun.*` or `node:*`. `readText` does not open the file in the server, so showing a snippet has no sync side effect.
- **Paths.** Printed relative to `handle.root` (a realpath). A location outside the root is printed absolute. URIs are compared by decoded path (S3 note).
- **Symbol label.** The printed name is the identifier at the resolved position (word under the cursor), not the raw `symbol` input, so it is right when `column` is used.
- **Definition.** Accepts `Location`, `Location[]` and `LocationLink[]`. Dedupe, max 5, `+N more`. Signature line is the target line, trimmed, 120 chars max.
- **Hover.** Accepts `MarkupContent`, `MarkedString` and arrays (a missing `contents` is empty). Code fences are removed (the fence line is dropped, the content kept), blank lines are dropped, text is trimmed. Cap 1,500 chars, cut at a line end when possible, plus `(… N more chars cut)`.
- **References.** Sorted by path then position. `limit` counts refs, not files; `limit` and `offset` are integers. Header range is `offset+1-offset+shown`, printed only when the page is not the whole list. Snippets are read once per file. Same-line duplicates are removed.
- **Dependents and stability.** `lsp_references` calls `openDependents` for the identifier, then queries. If files were opened or the answer is empty, it queries again until two consecutive counts match (at most 3 extra tries). The warming note comes from the last readiness wait. When the first wait already hit the cap (or there is no identifier), the dependents step is skipped, so a stuck server costs one cap, not three.
- **Warming.** The note is appended after the answer (and after resolution notes). An empty answer while warming says warming, never plain "not found".
- **Order of notes.** Answer, resolution notes (one line each), warming note.

## Readiness decision (open question from lsp-core)

Question: may `definition` and `hover` answer before full readiness? Measured on the two fixtures with the real ts-ls (Apple M3 Pro, Bun 1.4.4, fresh process each run, 3-5 runs per case):

- Full readiness first (all progress ended + 500 ms quiet): start+sync+wait about 735 ms, definition 13-22 ms, **correct** every run (single: `src/math.ts`, monorepo: `packages/core`).
- No wait (request right after `didOpen`): definition at about 240-255 ms total, but **wrong** in every run: it returns the import binding (`src/index.ts:1:10`) instead of the declaration. The answer is not empty, so a retry-on-empty guard cannot catch it. Hover after that was fine only because the definition request had already used the time.
- Decision: **both tools wait for full readiness**, same as references. Saving 500 ms cold is not worth a silently wrong answer. The golden tests lock the correct output. Warm calls are not affected (readiness is already reached).

Warm p50 (in-process `ToolCore.run`, 11 warm calls each, includes sync stat, resolve, request and format): definition 0.7 ms, hover 0.6-0.7 ms, references 1.8 ms (single) and 2.3 ms (monorepo), including the dependents scan. All far below the 300 ms bar. Cold first call: definition 760 ms on both fixtures; first references on the monorepo 1.56 s (dependents opened, stable-count check), 0.52 s on single after a definition call.

## Risks / Trade-offs

- **Outside edits to files groot never opened.** Measured on the single fixture: tsserver does watch these files itself, but lags by up to about 100 ms. A `definition` call right after another tool added lines to `math.ts` returned the old line (and a wrong snippet line); 100 ms later it was right. Fix (review): `staleFiles` checks each shown result range against the disk text; if it no longer covers one whole identifier in a workspace source file that is not open, the tool syncs that file (`didOpen` with the disk text) and asks once more. Zero cost when the check passes; a false positive (e.g. a string-literal property) costs one extra sync and request, once, because the file is then open. Known limit: a shift that by chance still lands on a whole identifier is not caught; refs past the shown page are not checked. `lsp-rename` must not rely on this check: its pre-write guard and a sync of every edited file stay required.
- **Dependents scan cost.** It walks and reads the tree on every `references` call. Measured on typescript-eslint (2,858 source files, 2,528 dirs, warm FS, Apple M3 Pro): 135-137 ms warm before the review; the serial `readdir` walk alone was 98 ms. Review fix: parallel `readdir` per level (batches of 64) and reading only files of groups with no open document (first sorted match per group wins, same picks as before). Now 61-78 ms warm on typescript-eslint, 4-8 ms on hono (462 files). Under the 200 ms bar, so no cache.
- Hover on a symbol with no docs returns only the signature: fine, that is the low-token goal.

## Decisions without the user

- Placement of the tools in `src/tools/` and the two `ToolContext` helpers (small API addition to the core).
- Definition and hover use full readiness (measured, see above).
- Printed symbol is the identifier at the resolved position; with no identifier (column on whitespace) the "for <symbol>" part is left out.
- Hover cut line `(… N more chars cut)` has no "how to get more": hover has no paging in the contract.
- Review: `lsp_references` prints `(showing a-b)` only when the list is cut (saves tokens when everything fits; the A2 truncated shape is unchanged). Hover drops blank lines (the A2 hover shape has none).
- Review: new arg type `integer` (JSON schema `integer`) for `limit` and `offset`; position args keep their own checks.
- Review: stale-range check and re-query for outside edits (see Risks); dependents scan made parallel and limited to unopened groups instead of a cache.
- Review: a non-`file:` URI in a result is printed as is instead of failing the call. An empty identifier (column on whitespace) prints answer lines without a label and skips the dependents scan.
- Not changed: tsserver's `(alias) …` plus `import x` hover lines stay (trimming them is a TS detail for the provider, not the formatter); the stable-count loop has no delay between tries (goldens on a cold monorepo pass; readiness already waited).
- No SCOPE/LOCKED CHANGE needed.
