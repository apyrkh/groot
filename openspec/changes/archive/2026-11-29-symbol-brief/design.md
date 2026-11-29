## Context

- `lsp_references` already does the hard part: open dependents (A5 step 3), ask with `includeDeclaration: true` and drop the definition targets itself (fix #6: the server's `false` is unreliable from a use site), ask again while the count changes, retry for stale files.
- `lsp_hover` at an import line gives `(alias) ...`; hover at the declaration gives the real signature and doc.
- `outline` maps LSP symbol kinds to labels (with the provider's `outlineLabel` hook). Reusing it gives the `kind` in the header with no language code in the tool.
- `ServerCaps` has no call hierarchy flag and the client does not declare it.

## Goals / Non-Goals

**Goals:** one call, compact, correct on both TS engines, callers on servers with call hierarchy and a fallback on the rest, no language names in tool code.

**Non-Goals:** no outgoing calls, no type hierarchy, no paging (one short answer; `lsp_references` pages), no change to readiness or sync.

## Decisions

### Data flow

```
symbol_brief ─► locate ─► searchReferences (dependents first, declaration dropped, stable)
             │              └► defs (definition targets)  → first = declaration
             ├─► at the declaration file: hover + documentSymbol (kind)       [parallel]
             └─► callers: prepareCallHierarchy + incomingCalls at the declaration, else uses
             ─► formatBrief (pure, goldens)
```

- `src/tools/ref-search.ts` holds the shared search: `searchReferences(ctx, found, {dropDeclaration})` returns `{places, defs, ask, warmingMs}`; `references.ts` uses it, so both tools count the same.
- The declaration file is opened in the server of the call (`handle.sync`), with no second readiness wait (the review found that `ctx.server` waits again and adds the open grace of `quietMs`). A declaration outside that server's root or in a file its provider does not claim would start another server, so then the hover is taken at the call site, with no kind, and the line is `uses:`.
- Call hierarchy is asked at the declaration position (the selection range start). Callers are the `from` items of `incomingCalls`, deduplicated by uri + range, shown at the first `fromRange`.
- `ServerCaps.callHierarchy`; the client declares `callHierarchy: {}`.

## Decisions without the user

- **Kind via `documentSymbol` of the declaring file**, using outline's mapper (`toNodes` is exported), matched by line and name (no other symbol of that line, so a parameter has no kind). Reason: hover text starts with language-specific words; the outline labels are already language-free (TS refinements live in `outlineLabel`). If it cannot be matched, the kind is left out.
- **Hover and kind at the declaration, not at the call site.** An import or a call site would give `(alias)`.
- **Signature = first block of the hover** (the first code fence, else the first paragraph), whitespace collapsed to one line, at most 200 characters; doc = first non-empty line after it that is not an `@tag` line, at most 120. Engines differ in markdown, so the parsing accepts both fenced and plain text.
- **Callers sorted by path and position, top 5.** Simple and stable; no ranking by call count.
- **Fallback is `uses:` with one reference of each of the first 5 files** (one site per file says more than five lines of one test file) (not callers with names): naming the enclosing symbol would cost a `documentSymbol` request per file. The word `uses` keeps the line honest. The reference is the first one not on an import line, through a new optional provider hook `importLine(lines, index)` (TS: the outline's import detection, also for multi-line lists): the first reference of a file is nearly always its import, which says only the file name. The first 5 files are read from disk for this, and edited ones are synced and asked again, as in `lsp_references`.
- **Module-level callers are shown as `(top level)`**: kind File, or kind Module with the file's name or path (or a `<…>` placeholder) as its name. ts-ls also reports a namespace as Module, and a namespace keeps its name.
- **Multiple definition targets:** the first is used and `(+N more definitions)` is added to the header.
- **Count excludes the declaration**, as in `lsp_references`.
- **No paging, no `limit` argument**: keeps the schema small. `lsp_references` is the way to the full list.
- **Engine flag `EngineSetup.callHierarchyPerProject`** (ts-ls and vtsls). Measured on the monorepo fixture: ts-ls `incomingCalls` returns nothing for callers in other packages, even after the dependents are open and even asked from a use site; tsgo returns them all. With the flag, when any reference lies in another project (found with `provider.projectKey`, walking up to the project markers), the tool gives `uses:` instead of an incomplete `callers:`. Cost on ts-ls: callers show up only when all uses are in one project (for example a single package without test files that sit in the spec project).
- **Client hover format is now `markdown` first** (was `plaintext` first). tsgo answered plain text with the signature and the doc glued with no separator (`...): numberSums the values`), which cannot be split. With markdown it sends a fenced signature and the doc; ts-ls already sent markdown. `lsp_hover` output on tsgo is now clean text too; the existing hover goldens did not change. It stays one client capability, not an engine option: markdown first is the common client order (VS Code asks the same), groot already strips fences for every engine (A2), and a future engine (for example pyright) sends fenced markdown the same way.
- **Benchmark baseline** is `lsp_definition` + `lsp_hover` + the first page of `lsp_references` (the count and some users), all at the same position, all in groot form. Not the full paged list: that would favor `symbol_brief` more.

## Risks / Trade-offs

- [call hierarchy across projects may miss callers on one engine] → goldens on both engines on the monorepo fixture show the real answer.
- [call hierarchy of a class or a method gives different callers than references] → accepted; it is what the server calls a caller.
- [extra requests (hover, documentSymbol, prepare, incoming) cost latency] → run in parallel where independent; warm p50 target is 300 ms.
