## 1. Core helpers and shared code

- [x] 1.1 `ToolContext.readText` and `fromFileUri`; verify a tool-core test (present file, missing file, uri decode)
- [x] 1.2 `src/tools/format/shared.ts`: path display, line trimming, symbol-at-position, notes block; verify unit tests

## 2. Formatters (pure) with golden tests

- [x] 2.1 Definition formatter (Location, LocationLink, many, none, outside root); verify goldens
- [x] 2.2 Hover formatter (markup, marked string, fences, long text, empty); verify goldens
- [x] 2.3 References formatter (grouping, paging, truncation, snippets off, empty, offset past end); verify goldens

## 3. Tools

- [x] 3.1 `lsp_definition` tool and arg table; verify with the fake LSP server
- [x] 3.2 `lsp_hover` tool; verify with the fake LSP server
- [x] 3.3 `lsp_references` tool with dependents, stable count, paging and warming note; verify with the fake LSP server
- [x] 3.4 Wire the table into `src/cli.ts`; update e2e and stdout-purity tests for the three tools

## 4. Real engine and decisions

- [x] 4.1 Golden integration tests on the single and monorepo fixtures (incl. cross-package references, truncation, not-found, drift, warming note)
- [x] 4.2 Measure cold and warm latency of definition, hover, references on both fixtures; decide the readiness level for definition and hover; record numbers in design.md
- [x] 4.3 MCP e2e calls each tool on a fixture under Bun and Node

## 5. Wrap-up

- [x] 5.1 `bun run check` passes; no leftover tsserver processes; `npm pack --dry-run` unchanged

## 6. Review fixes

- [x] 6.1 identifierAt at end of line; no empty label; skip dependents with no identifier; warming note from the last wait; one cap on a stuck server; integer `limit`/`offset`; non-file URIs; surrogate-safe cuts; hover with no contents
- [x] 6.2 Stale-range check and re-query for outside edits to unopened files; integration test
- [x] 6.3 Dependents scan: parallel walk, read only unopened groups; measured on typescript-eslint and hono
- [x] 6.4 Token trims: `(showing a-b)` only when cut; hover blank lines dropped; goldens updated
