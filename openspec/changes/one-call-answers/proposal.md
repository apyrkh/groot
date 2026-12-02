## Why

An agent's usual loop is: find a symbol, read its body, see who calls it and from where, then edit. Today groot answers "where" but not "what is in it": after `lsp_definition` or `symbol_brief` the agent still Reads the file (often the whole file for a 20-line function), and a references answer gives positions with no hint of which function each use is in. Each extra call costs a turn of context. D3 item 6 (`one-call-answers`) asks which options remove those round trips, measured with `bench-v2`. The `ab-test` (item 7) comes next and judges the result.

Measured on 2026-12-02 on the bench repos (hono with ts-ls, click with basedpyright; details and method in design.md):

- **Body sizes** (documentSymbol ranges, 190 hono files and 17 click files): functions p50 8-17 lines, p95 58-86; methods p50 3-9, p95 45-47; classes p50 30-33, p90 142-193.
- **Body instead of Read:** `compose` from its call site (hono): 987 tokens, 2 requests, 2 turns for `rg` + Read; 819 / 2 / 2 for `lsp_definition` + Read today; about 431 / 1 / 1 with the body. `augment_usage_errors` (click): 389 / 2 / 2 for `rg` + Read, about 168 / 1 / 1 with the body. The same lines cost 35-55% fewer tokens as plain text than through Read (Read adds a line-number column).
- **Enclosing function per reference:** +2% to +24% tokens on 5 of 6 references answers; +50% on click `Context` (a type annotation in 124 different functions). Latency: a 10-file page on hono costs 90 ms cold, 40 ms warm; Python 0-3 ms per file, except a re-export `__init__.py` (1.2-1.5 s per request in basedpyright, even warm).
- **Page size:** 6 of the 13 references tasks needed a second page. With 100 instead of 30: task 8 goes from 633 tokens, 3 requests, 2 turns to 510 / 1 / 1; task 21 from 1443 / 7 / 2 to 1130 / 2 / 2. Over the 8 TS and Python references tasks, requests go from 22 to 10.
- **Outline end lines:** +12% to +15% tokens on every outline (303 → 339, 707 → 809, 402 → 450, 1524 → 1732).
- **Repeated names in one file:** 68 of 190 hono files and 11 of 17 click files declare a name twice or more (mostly members such as `__init__`, `invoke`, `convert`).
- **Schema:** 1114 → 1184 tokens (+70; budget 1800). Guide: 235 → 245 tokens (budget 250).

## What Changes

- **`body` on `lsp_definition` and `symbol_brief`** (boolean, default false; one name on both tools). It prints the source of the definition as plain lines: the range of the server's document symbol at the target. Capped at 60 lines; past the cap, a line says how many lines were cut and which lines to Read.
- **Enclosing function per reference, by default** (no new parameter). `lsp_references` groups the references of each file by the function or class member that holds them: `src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39`. A name that is declared more than once in that file is qualified (`Context.invoke`). With snippets on, a line reads `12:9  in main: const cfg = parseConfig(raw)`. The `uses:` list of `symbol_brief` gets the same names. **BREAKING** for clients that parse the compact form.
- **Default page of `lsp_references`: 100** (was 30; the maximum stays 200).
- **Name in a file, without `line`.** `file` + `symbol` with no `line` resolves a symbol declared in that file (`symbol` may be `Class.method`), for every position tool. One match: used. Several: the answer lists them with line and kind, and nothing is picked. None: the answer lists the lines where the name occurs, or says it does not occur. Every name that `lsp_references` prints resolves this way to exactly that symbol (unless the file declares the same qualified name twice; then both are listed).
- **Cut, with the data in design.md:** `context: N` lines per reference, a multi-file `outline`, end lines in `outline`, and name lookup with no file.
- Routing guide: new lines for `body`, name addressing and enclosing names, within 250 tokens.
- Benchmark: 6 new tasks (33-38) for body, name addressing and enclosing names, with a `groot-before` flow (today's groot path) where it differs. The references flow pages by the header, not by a fixed 30.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `read-tools`: optional `line` (name in a file); `body` on `lsp_definition`; enclosing names and the default page of 100 in `lsp_references`.
- `symbol-brief`: optional `line`; `body`; names in the `uses:` list.
- `position-resolution`: new requirement for a name in a file without `line`.
- `rename`: optional `line`; an ambiguous name fails before any edit.
- `mcp-server`: the tool list scenario (`line` optional, `body`).
- `agent-guide`: guide content.
- `benchmark`: one-call tasks.

## Impact

- Code: `src/core/args.ts` (`line` optional, `symbol` text), `src/tools/common.ts` (`locate` with a name in a file), `src/tools/outline.ts` (outline nodes keep the selection column and the end line, not printed), a new `src/tools/enclosing.ts` (enclosing symbol per place, body range), `src/tools/definition.ts`, `src/tools/references.ts`, `src/tools/symbol-brief.ts`, formatters `definition.ts`, `references.ts`, `brief.ts`, `src/guide.ts`, `skills/groot/SKILL.md`, goldens.
- Bench: `bench/tokens.ts`, `bench/completeness.ts` (parser for the new compact form), `docs/BENCHMARKS.md`.
- No new tool, no new env var, no provider change. Language details stay in the providers (`outlineLabel`, `importLine` already exist). No locked decision changes: output stays plain text with relative paths and 1-based positions.
- Token numbers of tasks 1-26 change (page size and names); each change is listed in `docs/BENCHMARKS.md`.
