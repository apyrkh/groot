## Context

See proposal.md for why. Measured while planning (ts-ls 6.1.0, tsgo 7.0.2, monorepo fixture with a new `lookup.ts` in `core`, no document open except the ones named):

- tsserver `navto` ("No Project") fails with no open file on ts-ls; tsgo answers `[]`. Both need one open file.
- ts-ls sends `navto` with `file: documents.files[0]`, the most recently used document (any request that touches a document moves it to the front). tsserver then searches only the projects of that file. With `app-a` as the last file, `sumAll` (imported from `core`) is found but `lookupToken` (not imported) is not; with `core` last, both are found. Opening one file per project is therefore not enough for the standard `workspace/symbol`: the last file used decides.
- ts-ls `workspace/executeCommand typescript.tsserverRequest ["navto", {searchValue}]` has no `file`, so tsserver searches every loaded project. Items are tsserver's own (`kind` as a string, `start.line` 1-based, `file` a path).
- tsgo searches the whole workspace, including a package no open file imports or references, once one file is open, if that file belongs to a tsconfig project (a tool config outside every tsconfig gives nothing: found at review).
- hono (23 projects by `package.json`): 16 opened files take about 3.7 s cold on ts-ls; a warm query takes 10-20 ms.

## Goals / Non-Goals

**Goals:**

- `lsp_workspace_symbol` with the C5 shape, locked by goldens on both fixtures (ts-ls), on the TS 7 fixtures (tsgo) and with the fake server.
- It finds a symbol of a package with no open file, on both engines.
- The warm-up is bounded, says when it is cut, reuses project discovery and the document store, and lives behind an engine flag.
- Language details only in a provider or an engine.

**Non-Goals:**

- No `kind` filter, no path filter, no ranking of our own (the server's order is kept).
- No warm-up by the content of the query (no text scan of files for the query).
- No change to readiness, sync or the idle rules.

## Decisions

### Data flow

```
lsp_workspace_symbol ──► ctx.workspaces()
      per provider:  scanTree (walk once: files + project markers)
                     anchorFile ──► registry.acquire(root, anchor)   (starts or reuses the server)
                     warmProjects: open picks (flag) ──► waitReady
      per server:    handle.workspaceSymbols(query)   (engine hook, else workspace/symbol)
                     filter ignored dirs, dedupe, label (outlineLabel on the declaration line)
                     formatWorkspaceSymbol(entries, total, notes)   (pure, goldens)
```

- `scanTree` is the walk of `openDependents` moved out unchanged (parallel readdir, walk limit 50,000 files); `openDependents` calls it.
- `warmProjects` sorts source files (auxiliary files last, then by depth, then by path), takes the first file of each `projectKey` group, drops groups that already have an open document and opens the first 16 (flagged engine) or one file when none is open (any other engine). It never opens past the open-file limit (50), so the warm-up closes no document. The anchor used to start the server is the first file of that order, so it is also the first pick.
- One readiness wait per call: `ctx.workspaces()` waits only when the warm-up opened nothing (it waited already otherwise).
- Opened files go through `handle.open` (the document store), so the open-set cap, idle close, restart and outside-edit sync work as for any file.

## Decisions without the user

- **Engine flag `EngineSetup.workspaceSymbolPerProject`** on ts-ls and vtsls, as `callHierarchyPerProject` is. Not on tsgo (measured). vtsls was checked by hand at review with vtsls 0.3.0 (from `spikes/`, not a repo dependency, so not in CI) on the monorepo fixture: with the flag it finds `lookupToken` in `core` with no open file, and a last used file in `app-a` does not narrow the search (like VS Code, it sends `navto` without a file). So the flag is kept and needs no `navto` hook. vtsls adds `()` to function and method names; a small engine hook (`vtslsWorkspaceSymbols`) drops it so names match the source and the outline labels. The flag is safe either way: at worst it opens files a server did not need.
- **Engine hook `EngineSetup.workspaceSymbols`** (ts-ls only) with `navto` through `typescript.tsserverRequest`, because of the last-used-file behaviour above. It falls back to `workspace/symbol` on any error (for example a ts-ls that lacks the command), with one debug log line. The mapping of tsserver kinds to LSP kinds is in the TS provider (`navto.ts`); the outline labels refine it anyway.
- **Cap of 16 projects per call**, not 12 like dependents: a monorepo often has 20-40 packages and each project load is 0.1-0.4 s once the server is warm. Opened files stay open, so each repeat call goes on with the rest; the note says so. Chosen over a bigger cap to keep one call under about 5 s on hono.
- **Order of projects: shallowest file first, then path.** The main code of a repo tends to sit near the root (hono: `src/` before `runtime-tests/*`). Alphabetical order loaded 16 test-runtime packages first and missed `src/` on hono. No text scan of file contents by the query: the query is fuzzy (`lookup` finds `lookupToken`), so a scan would not be exact and would cost reads on large repos.
- **Auxiliary files last (review fix).** The shallowest file of a package is often a tool config (`vite.config.ts`) that the package tsconfig leaves out. Opening it loads only an inferred project: on tsgo, a fixture copy with `packages/core/vitest.config.ts` found nothing at all (it was the anchor and the only open file). A new optional provider hook `LanguageProvider.auxiliaryFile(relPath)` (TS: `*.config.*`, dotfiles, `.d.ts`) puts such files last; one is opened only when its project has no other file. On hono the root pick is now `src/compose.ts`, not `vite.config.ts`.
- **Open-file limit (review fix).** The warm-up opens at most `50 - open documents` files, so it never closes a document (the agent's or an earlier warm file). Without this, a workspace with more than about 50 project groups would rotate forever under "repeat the call". When the limit leaves projects out, the note is `(searched N of M projects; the open-file limit is reached, use rg for the rest)`. typescript-eslint has 48 groups, so it still fits.
- **Project groups are the provider's `projectKey` groups.** For TS a package's test files are their own group (`:spec`), as for dependents, because they often have their own tsconfig. So the note's "projects" counts those groups (hono: 23 groups, 14 of them build), and a package with tests uses two warm slots.
- **A warm file deleted since the scan** is skipped (that project counts as not loaded); the other picks still open.
- **Anchor file when the call has no file** is the first file of that order. `ctx.workspaces()` scans before it starts a server, so a language with no files starts nothing (the Python provider later does not start on a TS repo).
- **`ctx.workspaces()` is a new context call** and `registry.acquire` is unchanged. It returns one entry per provider with files, not one merged server.
- **The query is passed as given** (trimmed). tsserver does fuzzy and camelCase matching. No client-side re-ranking; the server's order is kept.
- **Labels from `outlineLabel` need the declaration line**: up to `limit` files are read from disk (once per file per call, not synced), never more than the shown matches. An import binding (`null` label) is dropped before it counts toward the cut; matches past the limit are not looked at, so `+N more` may count a few import bindings. Checked at review: ts-ls (`navto`), tsgo and vtsls return no plain import bindings (`sumAll`, imported in two packages, gives one match on each), so only a renamed import (`import { a as b }`) can be over-counted. Exact counts would read every file past the limit, so this is kept.
- **Ignored directories** (`provider.ignoredDirs`) are dropped from the answer: built `.d.ts` copies in `dist` would repeat every symbol.
- **Looks at most 500 matches** from a server answer (`navto` asks for 256 per project). On a very broad query `+N more` stops at that cap; the hint "a longer query" is the right one there anyway.
- **The tree is scanned on every call** (as for dependents): 3 ms on hono, 44 ms on typescript-eslint (2858 files). The warm-up runs before the capability check; every TS engine has `workspaceSymbol`, so this costs nothing today.
- **A match without a range** (LSP 3.17 `WorkspaceSymbol`) is shown without a line, with the kind label only; no `workspaceSymbol/resolve`.
- **Benchmark tasks 16-17 kept although groot does not win**: the baseline is one `rg` with a declaration regex, the strongest cheap baseline. Checked at review: it is a fair baseline, not a weak one to beat. Its line already shows the kind and the location, so an agent needs no Read after it, and the same `rg` over the whole repo (no `src` given) returns the same lines on hono. So `lsp_workspace_symbol` does not meet "Each new tool beats its baseline" (C7) on tokens; this is an open point for `release-v0-2`. Ratios 0.52x and 1.01x are recorded and explained. They are not part of the tasks 1-11 ratio. The schema grew by 76 tokens (1160 to 1236), so the tasks 1-11 ratio is 1.74x (was 1.78x); the C7 1.8x check is at `release-v0-2`.
- **Description and argument texts are short** (`Max matches`, `Name or part of one`) and the `groot_status` description was shortened to pay for the new schema.

## Risks / Trade-offs

- [a symbol in a project beyond the cap is not found on the first call] → the note says how many projects were searched and how to continue; shallow projects go first.
- [first call on a large cold repo takes seconds] → bounded by the cap and the readiness cap; later calls are warm (10-20 ms on hono).
- [`typescript.tsserverRequest` may change in ts-ls] → falls back to the standard request, which still works for the last used file's projects.
- [vtsls not in CI] → checked by hand with vtsls 0.3.0 at review (see the decision above).
- [a project whose only files are auxiliary, or whose shallowest real file is outside its tsconfig] → that project may load as an inferred project only; the note cannot tell. Rare once auxiliary files go last.
