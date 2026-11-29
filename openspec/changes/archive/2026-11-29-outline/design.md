## Context

See proposal.md for why. Current state:

- Tools reach a server through `ctx.server(file)`, which starts it, syncs the file and waits for readiness. `ServerAccess` has the synced text, the handle (`request`, `caps`) and the provider.
- The client capabilities sent at `initialize` have no `documentSymbol` entry. Without `hierarchicalDocumentSymbolSupport`, ts-ls answers a flat `SymbolInformation[]` sorted by name, with no nesting.
- Measured on a TS file with every declaration kind (ts-ls 6.1.0 and tsgo 7.0.2):
  - ts-ls (hierarchical): children sorted by name, not by line; type alias = kind Variable; `const` = Constant; arrow-function constant = Constant; enum member = Constant; no import bindings; `detail` empty; locals of functions are listed as children.
  - tsgo: in source order; type alias = kind Class (!); `const` = Variable; enum member = EnumMember; import bindings listed as Variable; getters = Property.
- The fixtures are tiny (a function and a constant per file), so goldens there are short.

## Goals / Non-Goals

**Goals:**

- `outline` with the C5 shape, locked by goldens on both fixtures (ts-ls), on the TS 7 fixture (tsgo) and with the fake server.
- The same labels from both TS engines for top-level declarations.
- Language details only in the TS provider.
- A benchmark task that beats a Read of the whole file, recorded like earlier items.

**Non-Goals:**

- No `kind` filter, no name search (that is `lsp_workspace_symbol`), no signatures or doc lines (that is `symbol_brief`).
- No tree-sitter fallback (Part B).
- No locals of functions.
- No change to readiness, sync or lifecycle.

## Decisions

### Data flow

```
outline tool ──► ctx.server(file) ──► handle.request("textDocument/documentSymbol")
             ──► toNodes(raw, source lines, provider.outlineLabel)   (tool: LSP tree → OutlineNode[])
             ──► formatOutline({file, nodes, depth})                  (pure, goldens)
```

- `OutlineNode = { line, label, name, children }` is neutral. `toNodes` is in `src/tools/outline.ts`: it applies labels, drops locals, sorts by line. `formatOutline` in `src/tools/format/outline.ts` applies `depth` and the caps and prints.
- The line is the line of the symbol's name (`selectionRange.start`), not of the whole range, so a doc comment or decorator above it does not move it. This is the line the agent passes to `lsp_*` tools as `line`.
- `ServerCaps.documentSymbol` is parsed in `src/lsp/caps.ts`. The client capabilities add `textDocument.documentSymbol.hierarchicalDocumentSymbolSupport: true`.

### Labels

- Generic names from the LSP `SymbolKind` table, in the tool (LSP is language-neutral). Variable = `var`, Constant = `const`, EnumMember = `member`.
- `LanguageProvider.outlineLabel?({kind, name, line, lines, index, parent})` returns a label, `null` (drop), or undefined (use the kind). `parent` is the final label of the enclosing symbol. The TS version (`src/providers/ts/outline.ts`) finds `<keyword> <name>` on the declaration line, using the symbol's own name so an enum member on its enum's line is not taken for the enum. A `const`/`let`/`var` whose value starts with `function` or an arrow gets `function`. A top-level symbol on an `import` line, or in the list of an import split over lines (walking up through binding lines to `import {`), is dropped.
- Children of an `enum` become `member` (ts-ls says Constant), and an accessor or an arrow-valued property becomes `method` (tsgo says Property for accessors). Both are TS provider rules: they even out engine kinds.
- Locals: children of `function`, `method` and `constructor` are dropped, decided on the final label, so an arrow-function constant counts as a function.

### Output

- `<indent><line>  <label> <name>`, indent two spaces per level (so top level has two), as in C5. Line numbers are not padded.
- Header counts listed symbols. `depth` cuts become `+N nested → depth=<depth+1>`, or `+N nested below depth=6 → Read for them` at the largest depth. More than 300 lines: `+N more symbols from line L → Read from there`, with `, or depth=<depth-1> for fewer` when depth is above 1, so every cut says how to get more (A2). The cap is a safety net for generated files; it is not a paging feature.
- Argument `depth`: integer, default 2, min 1, max 6.

### Guide

- One line, placed after addressing: "To see what a large file holds, call outline before Read; use depth: 1 for the top level only." `SKILL.md` is generated (`bun run gen:skill`) and its description names `outline`.

## Decisions without the user

- **Line of the name, not of the range start.** The C5 sample does not say. The name line is stable under doc comments and decorators, and it is what `lsp_*` tools take as `line`.
- **`depth` default 2, max 6.** The default is C5's. Six is more than real code needs and keeps the schema simple.
- **Locals of functions are not listed.** C5 shows only declarations; ts-ls lists locals as children, which would fill depth 2 with noise. Decided on the final label, so it is the same for both engines.
- **Label names.** `var` and `const` for plain variables and constants, `let` from the keyword (TS provider), `member` for enum members, `property` for properties and fields, `type` for type aliases (C5 sample), `function` also for arrow-function constants (so an agent sees them as callable). `method` also for accessors and arrow-valued class members (same on both engines, and callable).
- **Language details through an optional provider hook** `outlineLabel`, not in tool code. The kinds differ between engines for TS itself (type alias is Variable in ts-ls and Class in tsgo), so the kind alone cannot give `type`. It is a line-regex, not a parse: a declaration split over lines (`const f =\n (x) => x`) is labelled `const`.
- **Import bindings are dropped** by the same hook (tsgo lists them, ts-ls does not), so both engines give the same outline.
- **Flat `SymbolInformation` is accepted** (top level, `container.name`) for servers that ignore the hierarchical flag. Tested with the fake server only.
- **No `documentSymbol` capability gives an error** (`use Read`), not an empty outline.
- **300-line cap** with a count line that names the line of the first cut symbol, so the agent can Read from there (A2: every cut says how to get more). No `offset` argument: files that big are rare, and `depth` already narrows.
- **Tool order**: `outline` goes before `groot_status`, which stays last in the list. `readTools` is unchanged (the position tools).
- **Benchmark baseline is a Read of the whole file** (numbered lines), as the item says. Two hono files (564 and 798 lines) are used. Tiny fixtures are not benchmarked: a Read is as cheap there (§1 Target).
- **Fixtures stay as they are.** Goldens on both fixtures use their real files; a richer file (all kinds) is written into a fixture copy by the test (`test/tools/outline-shapes.ts`), so no existing golden or line number changes.
- **Guide wording says "large file"**, so agents do not call `outline` on tiny files.

## Risks / Trade-offs

- [The line-regex mislabels an odd declaration] → falls back to the kind label (still valid text); the cases are listed in unit tests.
- [A server reports ranges in another order or nests oddly] → siblings are sorted by line; unknown kinds print `symbol`.
- [`outline` of a small file costs about as much as a Read] → the guide says "large file".
- [tsgo and ts-ls differ for members (getters as `property` vs `method`)] → the TS provider labels accessors `method`; the shapes golden is the same on both engines, and the tsgo test compares the whole output.
