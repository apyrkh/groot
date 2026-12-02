## Context

D3 item 6 lists five options that could save round trips and asks to measure each with `bench-v2`, watching schema tokens. This design measures each, keeps three and cuts two (plus parts of a third). The `ab-test` (item 7) judges the result with real agents, so every kept option must show up in a transcript.

Current state that shapes the design:

- `lsp_definition` prints `<symbol> → <path>:<line>:<col>` and one source line per target. `symbol_brief` prints signature, doc line, ref count and 5 callers or uses. Neither prints a body, so the agent Reads.
- `lsp_references` prints a compact line per file (`path  12:9 48:3`) above 10 refs, source lines at 10 or fewer. Page size 30, max 200.
- `outline` builds its tree with `toNodes` (provider `outlineLabel`, no locals of functions) from `documentSymbol`, and keeps only the start line of each symbol.
- `symbol_brief` already opens the declaration file with `handle.sync` (no second readiness wait) and asks `documentSymbol` there.
- `locate` (tools/common.ts) resolves `file + line + symbol` on the synced text (position-resolution spec). `line` is required by the schema, and stays so in this change.
- Budgets: tool schemas 1114 tokens today (limit 1800); routing guide 235 tokens (limit 250).

## Goals / Non-Goals

**Goals:**

- Remove the Read after a definition, and the outline or Read that an agent needs to learn which function each reference is in.
- Fewer pages for references.
- Every new cost is measured; every cut is recorded with its reason.
- Keep the design measurable in the `ab-test`.

**Non-Goals:**

- New tools, new env vars, provider changes.
- Edits through groot (Part B), or changes to `outline`.
- Java measurements on this laptop (battery; jdtls not started). Java follows the same language-neutral code and is checked by the CI Java job.

## How it was measured

Scratch scripts (not committed) built the tool core in-process with the real providers and ran on the pinned bench clones: hono (ts-ls) and click (basedpyright), at the bench task positions. typescript-eslint (tasks 29-30) was not run, to save battery; its page numbers are estimated from the committed `bench/results/tokens.json`. Tokens: `gpt-tokenizer` o200k_base, like the bench. Baselines use the bench's own rules (`rg -n -w`, then a Read of the whole file when it has 200 lines or fewer, else 30 lines from the doc comment). "Exact Read" means a Read of exactly the body's lines, which is optimistic for the baseline.

## Decisions

### 1. `body` on `lsp_definition` and `symbol_brief`: kept, as an option

**What:** a boolean `body` (default false) on both tools, the same name on both. The body is the `range` of the server's `documentSymbol` entry at the target: the deepest symbol whose `selectionRange` holds the target position (all depths, so a local function works too). Among several targets, the body is printed for the target whose symbol has the most lines (an implementation over overload signatures; Python overload stubs have no symbol, so the implementation wins), ties to the first. The other targets keep their one-line form.

**Shape** (`lsp_definition`): the header gets the line span, and the body replaces the signature line:

````
compose → src/compose.ts:15:14 (lines 15-73)
  export const compose = <E extends Env = Env>(
  …
  }
````

- Plain lines, indented two spaces, no line numbers. Each line is cut at 200 characters with `…`.
- Cap 60 lines. Past it: `  +446 more lines → Read lines 353-798` (plus ` or outline` when the symbol has members), so the cut always says what was cut and how to get it.
- No symbol at any target: the targets print as without `body`, then `(no body: the server has no symbol at the definition)`. A library target (non-file URI): `(no body: library source)`; its source line is shown as today.
- `symbol_brief` with `body`: header with ` (lines a-b)`, the doc line, the body instead of the signature line, then the refs line.

**Data:**

- Sizes: hono functions p50 8, p95 58 lines; methods p50 3, p95 45; click functions p50 17, p95 86; methods p50 9, p95 47; classes p50 30-33, p90 142-193. 60 lines holds about 95% of functions and methods, and 60-70% of classes; a 60-line body is about 400-450 tokens.
- `compose` from its call site (hono): `rg` + Read 987 tokens, 2 requests, 2 turns; `lsp_definition` + Read today 819 / 2 / 2; with `body` about 431 / 1 / 1.
- `augment_usage_errors` from its call site (click): `rg` + Read 389 / 2 / 2; today 383 / 2 / 2; with `body` about 168 / 1 / 1.
- `getPath` (hono, 42-line body): the bench's 30-line Read window (481 tokens) misses 12 lines; the exact Read is 576; the body 439.
- Classes: `HTTPException` 33 lines, Read 363 vs body 229; `ClickException` 31 lines, 357 vs 225.
- The same lines cost 35-55% fewer tokens as plain text than through Read, and 10-15% fewer than with a number per line.
- Latency: `documentSymbol` of the target file takes 1-17 ms after `handle.sync`; through `ctx.server` it would pay the 500 ms open grace (measured 513-519 ms), so the body uses `handle.sync` like `symbol_brief` does.
- TS ranges start at the declaration and leave out the JSDoc (the doc line of `symbol_brief` covers it); Python ranges include decorators and the docstring.

**Why an option, not the default:** a body costs tens to hundreds of tokens, and an agent often wants only the place (before references or rename). The description says when to use it ("Source of the definition, instead of Read"), and the guide says it too.

**Why on both tools:** `lsp_definition` is the natural "read the callee" call; `symbol_brief` with `body` answers "what is it, what does it do, who uses it" in one request (today: brief + Read, 2 requests, 2 turns). One parameter name on both keeps it one concept. Schema cost: about 19 tokens per tool.

Alternatives:
- Body by default. Rejected: tasks 1, 6, 18 would grow from about 42 to 400+ tokens when the agent wanted only the place.
- Numbered lines. Rejected: 10-15% more tokens; the header gives the span, and the cut line gives the exact lines to Read.
- Body of every target. Rejected: up to 5 (or 20) bodies; the largest-symbol rule picks the useful one.

### 2. Enclosing function per reference: kept, as the default

**What:** for each reference on the page, the enclosing symbol is the deepest `outline` node (same `toNodes` tree, so provider labels apply and locals of functions are not nodes) whose range holds the reference. Names that are not plain identifiers (ts-ls names test callbacks like `describe('x') callback`, others `<function>`) are skipped, and the next node up is used. References on import lines (provider `importLine`) have no name. A name that is declared more than once in that file's outline is qualified by its containers: `Context.invoke`, `basicAuth.basicAuth`.

**Shape:**

- Compact form: per file, the references in position order are split into runs with the same enclosing symbol; runs are joined with ` · `; a run prints its name (if it has one) and then its positions:

  ````
  src/hono-base.ts  31:36 · basePath 271:24 · mount 401:37 · #addRoute 406:12 409:39 · request 530:65
  src/utils/url.ts  mergePath 193:11
  ````

- Snippets form: `  12:9  in main: const cfg = parseConfig(raw)`; lines with no name are unchanged.
- `symbol_brief` `uses:` items get the name: `src/a.ts:12 main`, like `callers:`.

**Data** (all pages, current page size 30; the separator measured with one extra ` · ` per file, so a little high):

- hono task 8 (`HTTPException`, 69 refs): 633 → 686 (+8%); task 9 (`mergePath`): 167 → 181 (+8%); `compose` (40 refs): 282 → 289 (+2%).
- click task 20 (`ClickException`): 164 → 204 (+24%); `augment_usage_errors`: 58 → 64; task 21 (`Context`, 195 refs): 1443 → 2166 (+50%). `Context` is a type annotation in 124 different functions, so almost every reference opens a new run. This is the worst case seen: +3.7 tokens per reference.
- Without the ` · ` separator the cost is lower (task 21: 2002), but `31:36 basePath 271:24` then reads as if `31:36` were in `basePath`. Clarity wins.
- Latency: a page of 10 files on hono costs 90 ms cold, 40 ms warm (`handle.sync` + `documentSymbol` per file, no readiness wait; `documentSymbol` without the wait was proven equal in server-budget). Python: 0-3 ms per file, but click's `__init__.py` (re-exports only) costs 1.2-1.5 s per request, warm too. Files whose references on the page are all on import lines need no symbols, so they are skipped: that removes the slow case and saves work on every barrel file.
- Repeats: in task 21, 31 of 124 enclosing names repeat in their file (`__init__`, `to_info_dict`); in task 8, 8 of 16 (hono middleware: `const basicAuth = (…) => { return async function basicAuth(…) }`). Hence the qualified form.

**Why the default:** the product owner's rule: a cheap thing that is almost always wanted is the default. "Who calls it, from where" is the third step of the loop; without names the agent needs one `outline` per file (hono-base: 303 tokens) or a Read. The cost is 0.2-3.7 tokens per reference, and the page-size change (Decision 3) more than pays it back on hono. No new parameter.

Alternatives:
- An option (`enclosing: true`). Rejected: agents rarely use options they are not told about, and a new parameter costs schema tokens on every session.
- Call hierarchy for names. Rejected: callables only, per project on ts-ls, and no names for type uses or imports.
- Names only in the snippets form. Rejected: the big lists (where an outline per file costs most) are compact.

### 3. Default page of `lsp_references`: 100

**Data:** 6 of the 13 references tasks needed page 2 (8, 21, 29, 30, 31, 32). Each page repeats the call, the header and the trailer (about 55-70 tokens) and adds a request. With 100 (no names): task 8 633 → 510, 3 → 1 requests, 2 → 1 turns; task 21 1443 → 1130, 7 → 2 requests; `compose` 282 → 220; task 29 6 → 2 requests (about -280 tokens, estimated); task 30 2 → 1 requests and turns. Over the 8 TS and Python references tasks (3, 8, 9, 20, 21, 27, 29, 30): 22 → 10 requests, 12 → 10 turns. With names and 100: task 8 563, task 21 1853.

**Why 100, not 200:** 200 would also put tasks 21 and 29 on one page, but saves only about 64 tokens there, and doubles the first page for an agent that wanted a sample (task 21: about 565 → 1066 tokens). The count and 5 callers are `symbol_brief`'s job. The maximum stays 200, so a call can still ask for it.

### 4. Name in a file, without `line`: split out

Section 4 (name addressing within a file) is split out to a later change `name-addressing`, waiting for the user's decision on the locked §1 Symbol addressing row; product owner recommends yes.

The design measured for it, kept here for that change: `line` optional for all position tools; with no `line`, `symbol` names a symbol declared in `file`, matched on the `outline` nodes by container chain (`invoke` matches `Context.invoke`), an exact full-chain match wins; several matches fail and list every candidate with line and kind; none lists the lines where the name occurs. Data: it makes Decision 2 actionable in one call: a references answer prints `Context.invoke`, and `lsp_definition {file, symbol: "Context.invoke", body: true}` returns that body. Today this takes `outline` (303-707 tokens on the bench files) or `rg -n` first, then the call: 2 turns. Example (click): `Context.invoke` by `rg -n "def invoke"` + an exact Read is 810 tokens, 2 requests, 2 turns; by name with `body` about 450 / 1 / 1 (estimated from the body size). Ambiguity is real (68 of 190 hono files and 11 of 17 click files repeat a name), so it is never resolved silently; the qualified form that references print resolves uniquely by construction, except two declarations with the same chain (overloads that the server lists twice), which list both.

Cut in any case: lookup with no file. `workspace/symbol` sees only loaded projects on ts-ls (S2) and the warm-up is capped, so a "unique" match can be wrong with no sign of it. `lsp_workspace_symbol` already does this in one call and lists all matches.

### 5. Cut: `context: N` per reference

No bench task needs lines around a reference. It multiplies the output by 2N+1 (N = 2 on task 20: about 900 tokens instead of 204) and adds a parameter. The enclosing name (Decision 2), the snippet line, and the body (Decision 1) cover "from where". A Read of a window at the printed position remains for the rare case.

### 6. Cut: multi-file `outline` and end lines

- Multi-file: no bench task needs several outlines, and an agent can send several `outline` calls in one turn already. It would save requests, not turns, and change the `outline` schema.
- End lines: +12% to +15% tokens on every outline (hono-base 303 → 339, context 707 → 809, parser 402 → 450, types 1524 → 1732). The start line of the next symbol already bounds a Read window, and `body` replaces the Read of a function once its line is known.

### 7. Shared code

- `src/tools/outline.ts`: `OutlineNode` keeps `endLine` (range end) from `documentSymbol`; `formatOutline` ignores it, so `outline` output does not change. (The selection column was for name addressing only.)
- New `src/tools/enclosing.ts`: symbols of a file through `handle.sync` + `documentSymbol` (soft: a failure leaves names out), the enclosing node of a place, the qualified name, the body range at a target. Language details stay in the providers' `outlineLabel` and `importLine`.

### 8. Benchmark

New tasks (ids after the Java tasks), each with `groot` and `baseline` flows and, where the old groot path differs, a `groot-before` flow (allowed by the benchmark spec). Task 36 (body by name) moves to `name-addressing`:

- 33 (hono): body of `compose` from its call site. groot: `lsp_definition` with `body`; before: `lsp_definition` + Read; baseline: `rg` + Read.
- 34 (hono): body and users of `mergePath`. groot: `symbol_brief` with `body`; before: `symbol_brief` + Read; baseline: `rg` + Read.
- 35 (click): body of `augment_usage_errors` from its call site, as 33.
- 37 (hono) and 38 (click): which functions use `mergePath` and `augment_usage_errors`. groot: `lsp_references`; baseline: `git grep -n -p -w` (prints the enclosing function line per hit, a fair "rich" baseline).

The references flow pages by the header's range, not a fixed 30. The compact-form parser (`bench/completeness.ts`) learns the runs. Task 32 (Java) stays and is run by CI or on power only.

### 9. Measurable in the `ab-test`

Each kept option leaves a trace in a transcript: `body: true` calls; calls with no `line`; Reads of a file right after a `lsp_definition` or `symbol_brief` on it (the waste `body` should remove); references pages per task. The `ab-test` item should count these per session.

### Decided by the product owner on 2026-12-02

The user delegated product decisions for this item. The product owner (an LLM coding agent, groot's target user) gave this guidance, applied above:

- The loop is find → read body → callers → edit; a whole-file Read to see a short function is the main waste to remove.
- Defaults over options: a cheap, almost-always-useful thing is the default (enclosing names); an expensive thing is an option whose description says when to use it (`body`).
- Schema tokens are paid every session: each parameter must earn its place; prefer one well-named parameter (one `body` on both tools; no `context`, no `enclosing` flag). Measured before and after: 1114 → 1184 with name addressing; about 1169 without it (its share was about +15).
- Truncation always says what was cut and how to get the rest (body cap line).
- Name addressing only with explicit ambiguity, else cut: kept for a file (candidates listed), cut with no file. Split out to `name-addressing` (see Decision 4).
- Bigger page decided from data: 100.
- Measure on TS and Python, skip Java on battery; add bench tasks where the bench could not measure (tasks 33-38).
- Cut any option the data does not support: `context: N`, multi-file outline, end lines, no-file lookup.

### Approval

Approved by the product owner (the user delegated product decisions) on 2026-12-02, except section 4 (name addressing), which changes the locked §1 "Symbol addressing" row and needs the user: split out as described in Decision 4.

### Decisions without the user

- The body cap of 60 lines, the 200-character line cut, and the largest-symbol rule among targets.
- The compact run form with ` · `, the `in <name>:` snippet prefix, and qualifying only repeated names.
- Made while building:
  - Outline nodes keep the first line of the symbol's range as well as the last (not only `endLine`), so a reference in a Python decorator or on a declaration's first line belongs to that symbol.
  - Overloads: ts-ls and tsgo answer a call site with the one matching overload signature only, so the largest-target rule alone would print a one-line signature. A one-line symbol whose siblings have the same name and kind is replaced by the largest of them (the implementation); the header shows the implementation's position, so the position and the `(lines a-b)` span name the same symbol (review fix; the first build kept the signature's position). In `symbol_brief` the header likewise gives the position of the target whose body is shown; kind, doc line and callers stay those of the first target. Python overload stubs have no symbol, and the rule over the targets already picks the implementation.
  - Overlapping siblings in the outline tree (basedpyright lists `self.side` beside `__init__`, flat answers list methods beside their class): a callable node wins, then the smallest range.
  - A name with a parameter list (jdtls: `total(List<Shape>)`, `Base(String)`) is cut to its identifier for the enclosing name. Names with quotes in the list (`it('x')`) are not, so test callbacks stay skipped.
  - Review fixes: concurrent borrows of one file share it (a count of loans per open; the last release closes it, and a late release after the file was dropped and opened again does nothing); a symbols timeout ends the symbol looks of the call (names or body), so a stuck server costs one timeout, not one per file; on a size tie the implementation target wins over a signature that gave way to it; `(no body: library source)` only for targets outside the workspace; a markdown rule (`---`, basedpyright's hover) is never the doc line of `symbol_brief`.
  - Body lines keep their indentation (only trailing spaces are cut), so a copied line still matches the file.
  - Files opened for symbols are borrowed, not kept open: `DocumentStore.borrow` opens a file that was not open past the open-file limit (no open document is closed for it), skips the open grace of readiness, and closes it right after the `documentSymbol` answer; names are asked one file at a time. ts-ls answers `documentSymbol` only for open files, so a look without `didOpen` is not possible. Kept open, a 100-ref page filled the 50-document limit: the first bench run showed task 17 (`lsp_workspace_symbol`) with "the open-file limit is reached", and it would also close the files that keep dependent projects loaded.
- Skipping names on import lines (and so the symbols request for import-only files).
- The guide wording (draft below; 245 tokens with the name-addressing clause, which moves to `name-addressing`):
  - "Address a symbol with file + line + symbol; no column needed." (unchanged)
  - "Call outline before a Read of a large file; depth: 1 for the top level only."
  - "To read a function or class, call lsp_definition with body: true instead of Read. kind: type or implementation."
  - "To learn what a symbol is and who uses it, call symbol_brief (body: true adds the source)."
  - "With no file, find a symbol by name with lsp_workspace_symbol."
  - "lsp_references groups refs by enclosing function and pages with limit and offset. Source lines show for 10 refs or fewer; snippets: true or false forces them."
  - "After edits, call lsp_diagnostics with the files you changed. If a call is slow or fails, call groot_status."
  - (the "when" and rename lines unchanged)

## Risks / Trade-offs

- **§1 "Symbol addressing" is a locked decision.** Decision 4 would add a mode to it, so it is split out to `name-addressing` and waits for the user. Nothing in this change touches addressing.
- **Python worst case for names** (+50% on task 21). Accepted: still far below `rg` (4164), and the page change pays part of it. The `ab-test` will show if agents ignore names; then they can move behind `snippets`-style auto rules with data.
- **Latency:** names add about 4-9 ms per new file on a TS page; a 100-ref page can span 30+ files (about 200-300 ms cold). The warm p50 limit (300 ms) is checked with `bench/latency.ts`. Requests are soft: a failure or timeout leaves names out, never fails the call.
- **More open documents:** names and bodies open files in the server (`didOpen`), like references already do for snippets' disk reads. The server budget (item 5) already bounds memory.
- **Overloads in TS:** what ts-ls and tsgo return as symbols for overload signatures is checked by a fixture test (task 3.4); the largest-symbol rule is designed to pick the implementation.
- **Clients that parse the compact references form** see a new shape (BREAKING in the proposal). groot's own bench parser is updated; no other parser is known.
- **Claude Code's Edit needs a Read first.** A body does not count as a Read there, so the saving is on files the agent reads but does not edit (callees, callers): the usual case. The `ab-test` will show the real share.
- **C7 numbers move** (tasks 1-26): page size and names change tasks 3, 8, 9, 20, 21. Each change is listed in `docs/BENCHMARKS.md`, as `fix-missed-refs` did.

## Migration Plan

No data or config to migrate. The JSON schema keeps every argument; `line` only stops being required. Rollback is a revert.
