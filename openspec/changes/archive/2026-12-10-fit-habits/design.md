## Context

See proposal.md for the why. Built after `shell-only` (shell command only, 0.9.0) and after `trust-fixes`, which gives one body rule for `def`, `brief --body` and `at`: whole up to 80 lines, else 60 lines and a cut line (`bodyLines` in `src/tools/format/body.ts`). This change does not repeat `trust-fixes` (lists, `check` on tests, foreign flags, `\|`).

What the experiments showed (throwaway files outside the repo and test files of this repo, groot built from `shell-only`, both engines):

- **at.** In a 242-line generated React component, `groot at` on a JSX line, on a line inside a 32-line `const columns = [...]` and on a line in the return gives `function Page (lines 5-246)` on both engines: today the body is cut at 60 lines, so the asked line is not shown. A line in a handler (`const onSave = async () => {…}`) or in `items.map((item) => …)` already gives that small symbol. The data `at` already has (`OutlineData.nodes`, locals kept) holds `const columns` with its range, so a window can use it at no extra cost.
- **Exports.** Raw `textDocument/documentSymbol` on a file with `export const a`, `export { b, c as cc }`, `export default function d`, `export * from`, `export { x } from`, `export type { T } from` and `export default E`:
  - tsgo: no `detail`, no `tags`; it lists `b` and `cc` on the `export {` line, and `x` and `T` on the re-export lines, as variables.
  - typescript-language-server: no `detail`, no `tags`; it lists `default` (a constant) for `export default E`, and nothing for the lists and re-exports.
  - So neither server says what is exported. tsserver's `navtree` has `kindModifiers: "export"`, but only for the keyword, and tsgo has no `navtree`. The source text is the only source that is the same for both engines.
- **Tests.** Both engines name a callback passed to a call with a literal first argument: `describe("cart") callback`, `it("adds an item") callback`, `it.skip("skipped one") callback`, `test.only(…) callback`, `test.describe("playwright style") callback`, `afterAll() callback`, with the callback's range, nested as the code is. Same names and ranges on tsgo and typescript-language-server. Differences:
  - A computed title gives `it() callback` on both.
  - A title over about 150 characters is cut by the server, differently (`…,...` on tsgo, `…mo...)` on ts-ls).
  - `test.each([...])("x", cb)` and `describe.each`: tsgo gives `<function>` with a range, ts-ls drops it.
  - `it("x")` without a callback and `it.todo("x")`: no symbol.
  - Today `outline` shows only top-level `describe(…) callback` entries (made-up names in a body are dropped by `tsOutlineLocal`), and `at` already answers with the enclosing `test("…") callback` and its `describe`.
- **Tree-sitter for TS, for comparison.** `tree-sitter-typescript` 0.23.2: `tree-sitter-typescript.wasm` 1.41 MB and `tree-sitter-tsx.wasm` 1.45 MB (today `grammars/` is 156 KB). Cold load 48 ms and parse of a 484-line test file 12 ms with the repo's `web-tree-sitter`. It would work, but it adds 2.9 MB for what the servers already give.
- **Outline of a folder today.** `groot outline src` fails (`no provider for this file`). 26 separate `groot outline` calls on `src/tools` took 4.2 s (one server start each). `rg "^export" src/tools` prints 134 lines (about 9.7 KB).

## Goals / Non-Goals

**Goals:**
- Each part has a fixture or golden test that fails before and passes after.
- Same text on tsgo and typescript-language-server for every new output.
- Outputs stay plain text from pure formatters; language rules stay in the TS provider.

**Non-Goals:**
- CommonJS exports (`module.exports`, `exports.x`), `export =`.
- Following `export *` into the target file.
- `.each` test tables, test calls without a callback (`it.todo`), and calls with no literal title other than the computed-title form below.
- A flag to size the `at` window.
- Ranges for entries other than test entries.

## Decisions

### A. at-window

- **Goal (owner, 2026-12-10).** `at` no longer hides the asked line in a big symbol. It is not meant to replace `sed -n`: the window and its gap lines give exact ranges, and the agent may read more with `sed -n`.
- **When.** Only when `bodyLines` would cut: the symbol has more than 80 lines (`BODY_MAX_LINES + BODY_SOFT_LINES` of `trust-fixes`). A smaller symbol is printed whole, as today. `--no-body` is unchanged (the name line only).
- **Window.** For each asked line L:
  1. W = lines L-20 to L+20, inside the symbol (41 lines; the median `sed -n` window in the scan was 41 lines).
  2. B = the largest node inside the symbol that holds L and has at most 80 lines, from all nodes `at` already has (locals, object literals, anonymous callbacks, and the places of CSS, HTML and JSON). If B is not inside W, W grows to hold B; if W is then over 80 lines, W = B.
  - Several asked lines in one symbol: one window each; windows that overlap or touch are merged.
  - Alternative: a fixed window only. Rejected: a 32-line `columns` array cut in the middle makes the agent read again.
  - Alternative: a `--window N` flag. Rejected: the brief prefers a good default, and no evidence asks for other sizes.
- **Head.** The symbol's lines from its first line to the line of its name, at most 3 lines (decorators, a multi-line `export const X =`), unless the window already holds them.
- **Line numbers.** In the window form every shown line has its number: `  <n>  <text>`, the text cut at 200 characters as in a body. A whole body keeps the form of `def` (no numbers). Without numbers the agent cannot tell which line of a window is L.
- **Gaps.** `  … lines a-b` between parts. The last gap, when the window ends before the symbol, is `  … lines a-b; another place: groot at <file>:<line>`. The header line is the same as today.
- Example (a line in the JSX of a 242-line component):

  ```
  src/Page.tsx:100 → function Page (lines 5-246)
    5  export function Page({ id, items }: Props) {
    … lines 6-79
    80        <p data-i="75">{open ? "a" : "b"} 75</p>
    …
    120       <p data-i="115">{open ? "a" : "b"} 115</p>
    … lines 121-246; another place: groot at src/Page.tsx:<line>
  ```
- **Where.** The window is chosen by a pure function in `src/shell/at.ts` (next to `enclosingSymbol`), and printed by `formatAt`. It is not language-specific: CSS, HTML and JSON `at` get it from the same nodes (a 300-line `dependencies` object, a long `<main>`).

### B. outline-exports

- **Source of export data.** A new optional provider hook, `outlineExports(lines)`, returns the exported names (`export` or `export default`, with the alias of `b as c`) and the re-export statements with their first line and their text joined to one line. The TS provider reads the source with small rules:
  - a declaration line with `export` (and `default`, `declare`, `abstract`, `async`) right before the keyword and the name;
  - `export { a, b as c };` lists without `from`, also over several lines;
  - `export default <identifier>;`;
  - re-exports: `export *`, `export * as ns`, `export { … }` and `export type { … }` with `from`, also over several lines.
  - Lines inside block comments and template strings are not special-cased (a rare false mark, no wrong code).
  - Alternative: tsserver `navtree` `kindModifiers`. Rejected: ts-ls only, and it does not see `export { }` lists.
  - Alternative: reuse the `EXPORTED` line regex of `symbolTier`. Too weak alone (lists, default by name); `symbolTier` keeps it as is.
- **Marks.** Only top-level entries. The label gets a prefix: `5  export function Page`, `4  export default function d`, `3  export function c as cc`. The servers' entries on export statement lines (tsgo's list names, ts-ls's `default`) are left out by the TS `outlineLabel` (`null`), so both engines agree.
- **Re-export entries.** Label `export`, name the statement after `export`, cut at 120 characters with `…`: `12  export * from "./button"`, `13  export { a, b } from "./x"`. They count as entries. `at` on such a line answers with that entry instead of the "top level" error.
- **Several files.** `outline` takes any number of file paths; a shell glob gives them (`groot outline src/*.ts`, `src/**/*.ts` with `globstar`).
  - A folder is not taken (owner, 2026-12-10): it is an error line for that path, `<folder> is a folder; pass its files, e.g. groot outline <folder>/*.ts`, with the other paths still answered (exit 1). Reason: the agent sees which files it asks for, and groot has no folder walk, no test filter and no paging to explain.
  - With more than one file the default depth is 1. `--depth` given wins.
  - Sections are separated by an empty line, each with its own header and notes.
  - Budget: the sum of entry lines of all sections is at most 300 (`OUTLINE_MAX_LINES`). The first file is always shown (with its own cut). When the next file does not fit whole, the answer ends with one honest line, `+<K> more files not shown, from <file>; outline them in another call`, and those files are not sent to the server. No `--offset`: the agent names the rest itself.
- **`--exports`.** Each file shows only its exported top-level entries and its re-exports, depth 1, header `<file> — N exports`. In a several-file answer, files with no exports print no section; one last line counts them: `(N files with no exports)`. With one file: `<file> — no exports`. `--exports` with `--depth` is a usage error (`--exports and --depth cannot be used together`).
  - Size: `src/tools/*.ts` of this repo (26 files, 134 `^export` lines) gives about 160 lines, about 1,300 tokens, against about 2,500 tokens for `rg "^export" src/tools`.
  - Alternative: no flag, `--depth 1` with marks. Rejected: on many files the non-exported helpers double the output, and the question "what does this package export" is the habit (139 calls by 90 agents).

### C. outline-tests

- **Option chosen: the language server's own symbols (option 2).** Both engines already name and nest the callbacks with their ranges (Context). No new dependency, and `at` and `grep` already use these nodes.
  - Option 1 (tree-sitter TS/TSX): 2.9 MB more in the package, a second parser for TS, and it would need its own names and ranges. Rejected.
  - Option 3 (a line scanner with bracket matching): the server already gives what it would compute; it would only add `.each`. Rejected for now.
- **Which calls.** The TS provider keeps a callback whose server name is `<callee>(<args>) callback`, where the callee is `describe`, `it`, `test`, `suite`, `context` or `bench`, optionally with `.only`, `.skip`, `.todo`, `.concurrent`, `.sequential`, `.fails`, `.fixme`, `.serial`, `.describe` or `.step` (`test.describe.only`, `test.step`), or a hook `beforeAll`, `beforeEach`, `afterAll`, `afterEach`. In any file (the names are narrow), at any depth, also inside a function body (where `tsOutlineLocal` drops made-up names today).
- **Label and name.** Label `test` (a generic word; `symbolText` prints a `test` entry as its name alone). Name: `<callee>(<title>)` without ` callback`, the title as the server wrote it, cut by groot at 100 characters with `…`, so the server's own cut (about 150, different per engine) never shows. A computed title (`it() callback`) takes the first argument from the source line of the call when the call, the argument and the callback start are on that line (`it(name + " computed")`), else `it(…)`. Hooks: `beforeEach()`.
- **Ranges.** A test entry prints `<start>-<end>` where other entries print the line: `    7-9  it("adds an item")`. The agent sees the size and can go straight to `groot at`.
- **Depth.** Without `--depth`, test entries are listed at any depth under a listed test entry; their other children follow the normal depth. With `--depth N`, N holds for all. A deep `describe` tree is the common case, and the agent asked for the file, not for a depth.
- Example (`groot outline src/cart.test.ts`):

  ```
  src/cart.test.ts — 9 symbols
    3-46  describe("cart")
      4-6  beforeEach()
      7-9  it("adds an item")
      10-12  it.skip("skipped one")
      16-20  describe("nested")
        17-19  it("works in a function expression")
      38-42  test.describe("playwright style")
        39-41  test("pw test")
    48  function handler
  ```
- **`at` and `grep`.** They use the same nodes, so the header becomes `src/cart.test.ts:8 → it("adds an item") (lines 7-9) in describe("cart") (lines 3-46)`, and a `grep` hit in a test is shown under its test. A test over 80 lines gets the window of part A.
- **Cut line.** C is not the big part (the server does the work): about the size of A. What waits: `.each` tables (tsgo `<function>`, ts-ls nothing; needs a source scan), `it.todo` and callbacks passed by name (`it("x", handler)`), which have no symbol.

### D. instructions-v2

- **The idea (owner, 2026-12-10).** `sed` and `rg` are not the enemy; the guess is. groot finds the place and gives exact line ranges; the agent may then read exactly those lines with `sed -n`, or search in one file with `rg`. So the block has no swap `sed -n A,Bp file` → `groot at`, and it says the idea in one plain line.
- **Block.** Same header. The intro says what groot is and that it finds the place, in subagents too. Then the swap lines that remove a guess, the idea line, `Commands:`, the command lines (one per command; `def` folds `--no-body`, several names and `--type` into one line; `rename` and `mv` show `[--dry-run]`), then three fact lines and `--help`. Every command stays, also `brief`, `hover` and `impl` (owner's decision). No project names, no counts.
- The swaps:
  - `cat a.ts` to find one function → `groot outline a.ts`, then read the lines it names;
  - `rg -n X -A20 a.ts` → `groot def X`;
  - `rg "^export" a.ts` → `groot outline a.ts --exports` (several files: `src/*.ts`);
  - `rg "it\(|test\(" a.test.ts` → `groot outline a.test.ts`;
  - `rg X src` for the uses of a symbol → `groot refs X`.
- The facts: output is already capped and a cut says how to read the rest, so no `| head`; tests are left out of `grep` unless `--tests`; several commands fit in one shell line with `;`. The several-matches line stays.
- Old and new: the old block has 22 lines and 584 tokens (o200k_base); the new one is measured by the budget test and stays at most 620.
- **Source.** `src/guide.ts` gets `INSTRUCTION_SWAPS`, `INSTRUCTION_IDEA` and `INSTRUCTION_FACTS` beside `INSTRUCTION_LINES`; `renderInstructions` prints intro, swaps, the idea, `Commands:`, lines, facts, `--help`. The test that every line is a command that runs also takes the groot side of each swap.
- **`--help`.** New usage of `at` and `outline`, and one footer line: `Output is capped: a cut line says how to read the rest, so | head is not needed. Several groot commands can share one line with ;.` Today's help is 41 lines; the limit is 45.
- **D11 text.** Item 4 said `brief`, `hover` and `impl` leave the block and that the block gets shorter. The owner kept every command and gave the guiding idea; the item text is changed to say so, in this change.
- The groot block in the owner's global CLAUDE.md is updated by the owner after the release (it is not in the repo).

### E. Line ranges everywhere

Every reading command (`def`, `def --no-body`, `brief`, `refs`, `impl`, `hover`, `at`, `grep`, `outline`, `symbols`, `check`, the several-matches list, the "also members" note, the body-cut note) is run on this repo, and each answer is checked: it gives `file:line` or a line range that an agent can pass straight to `sed -n A,Bp` (the file as a path from the working directory, the lines as numbers, not only a symbol name). An answer that does not is fixed in the smallest way (a range added to an existing line, not a new line), with a golden. The findings are listed in `tasks.md`.

### F. Bench

- `bench/usage-scan.ts` gets three counts for the rescan, printed as counts only, with unit tests on made-up transcripts:
  - whole-file reads of TS/JS files: `cat <file>`, the Read tool with no `offset`/`limit`, and `sed -n 1,Np <file>`;
  - range reads (`sed -n A,Bp`, `head`/`tail -n`, Read with `offset`) that follow, within the next 3 tool calls of the same agent, a groot answer that names the same file;
  - `rg`/`grep` over a folder (or no path) with one bare identifier as the pattern (the habit that `groot refs` replaces).
- Leftovers: `bench/results/tokens.json` holds 6 calls counted twice as `groot groot` (corrected in place, as the rerun needs a private repo); `bench/ab/stream.ts` counts one groot call for `groot a && groot b` and `groot a; groot b` (it counts each); `spikes/s13-compare.ts` imports the deleted `bench/client.ts` (deleted, as other dead spike scripts were; its results stay in `spikes/results/`).

### Version

`package.json` 0.10.0; "Release notes 0.10.0" above "Release notes 0.9.0" in `docs/project-context.md`, in the form of 0.9.0 (one line what, then New, Changed (breaking output), How to move). 0.9.0 was built but not published (owner): 0.10.0 is the first release of `@apyrkh/groot`, so its notes open with one line that it holds 0.9.0 (pointer to its notes) plus `trust-fixes` and `fit-habits`. The status line at the top, D11 item 3 and D11 item 4 are marked built.

### Decisions without the user

- A: the window is 20 lines each side, widened to a whole inner block of at most 80 lines; no flag; window lines are numbered, whole bodies are not.
- A: the head is at most 3 lines (first line to the name line).
- A: the JSON test uses a long array, not a long object: each key of a JSON object is a place of its own, so `at` on a line of `dependencies` answers with that one key (as today), and no window is needed. A long array of strings has no inner places, so it gets the window.
- A: window line numbers are not padded to one width (`  5  …`, `  120  …`); the text keeps its own indentation.
- B: export data from the source in the TS provider (the servers do not give it); re-exports are entries, not followed.
- B (owner): no folder form and no paging; a folder is an error with a hint to pass files.
- B: default depth 1 with several files; one 300-line budget; the files over it are named in one last line and not asked.
- B: `--exports` is a flag (the "what does this export" question); with `--depth` it is a usage error.
- B: the provider hook is `outlineExports(lines)` and returns data (declaration lines, named exports, re-exports, statement lines); the outline tool applies it (`withExports`) with no language rule of its own: it drops top-level server symbols on statement lines, marks, and adds re-export entries.
- B: the budget counts the entry lines of each printed section; the file that does not fit is asked (to know its size), the ones after it are not. The `outline` command answers a file with no data (a fake core in tests) by its text lines.
- C: the server's callback names, label `test`, ranges only on test entries, titles cut at 100 by groot, hooks included, any depth without `--depth`; `.each` waits.
- C: the hook is `outlineTest` (the shown name of a test entry, or undefined), beside `outlineLabel`; a test entry has locals like a function (`HAS_LOCALS`), so its plain locals and map callbacks stay out. tsgo cuts a long name and drops its end (`it("long tit...`, no `) callback`); the TS rule takes that form too, so both engines give the same name. The `.each` form gives `<function>` on both engines today (not "ts-ls drops it"); it stays out.
- C: `outline` has no default depth in its arguments any more: the tool uses 2 and knows when no depth was asked for.
- D (owner): the swaps remove guesses, no `sed -n` → `at` swap; one idea line; `Commands:` as one sub-header; the D11 text follows the owner's "keep every command" and the idea.
- D: the block has 26 lines and 610 tokens (old: 22 lines, 584 tokens), within the 620 budget. The idea line is a plain line between the swaps and `Commands:`.
- E: `hover` found by name gets one first line `<name> → <file>:<line>` (a new line: the answer had no place to add a range to); with a place it is unchanged. `grep` names the range of the symbol around a hit's symbol. `refs` keeps its form: each use has its line under its file, and a range per enclosing function would cost a few tokens on every line.
- Bench: `tokens.json` is corrected in place, not rerun: a rerun needs the hono and typescript-eslint clones and would also change every answer to this version's output, which mixes two changes in one file. The `tokens.ts` code already counted the `groot` word once.
- Review fixes (2026-12-10): lines that start inside a block comment or a template string are not read for exports (test files hold sources in template strings, which gave false marks and false re-export entries); `export default typeDefs;` is a default by name (a keyword at the start of a name is not a declaration); an imported name exported again (`export { a }`, `export default A;`) is an entry of its own; an anonymous or expression default is an entry `export default <text>`, in place of the server's `default` symbol; `export const { a, b } =` is marked; a file with only CommonJS exports says `no exports found (CommonJS exports are not read)` in the exports view, not `no exports`; siblings on one line merge only with the same mark. A `--depth` of 2 or more keeps every test entry (the `--depth N` hint never hides tests); `--depth 1` holds for all. A computed test title with a comma in a string is read whole. Bench: a reader piped into `sed -n`, `head` or `tail` is a range read; chained groot calls also split at new lines.
- Bench: a range read is a read of part of a file not from line 1 (`sed -n a,bp` with a > 1, `head`, `tail`, the Read tool with `offset`); a groot answer names a file when its result text holds the path with a TS/JS extension.

## Risks / Trade-offs

- [A: numbered lines in a window and unnumbered lines in a whole body] → the header says which form; numbers are needed only where lines are missing.
- [A: a window inside a JSX tree may start or end inside an element] → the gap lines give the ranges; another `at` or the cut line gets more.
- [B: text rules miss `export` inside comments or strings, or odd forms (`export const { a, b } = obj`)] → those names are just not marked; a fixture lists the forms that are covered. The marks never change which symbol a command picks.
- [B: dropping the servers' export-list entries is a visible output change] → alpha; both engines now agree.
- [B: a glob of 500 files] → only files up to the budget are asked; one line names where the rest start.
- [C: a call named `it`/`test` in application code is shown as a test entry] → rare, and still a real block with its range.
- [C: the server cuts long titles at about 150 characters] → groot cuts at 100 first, so the text is the same on both engines.
- [Spec deltas] → `shell-only` modified `Commands`, `Flags` and `agent-guide`; `trust-fixes` modified read-tools `lsp_definition output`. Both are archived on `main`; the deltas here were checked against `openspec/specs/` after the rebase and start from those texts.

## Size

About 1,000 lines with tests.
- A: about 120 in code (window choice, `formatAt`), goldens for TS and JSON windows.
- B: about 200 (provider hook and TS rules, marks and re-export entries, several files, budget, `--exports`), plus fixtures.
- C: about 100 (keep rule, label and name, ranges, depth rule), goldens on both engines.
- D and E: about 100 (guide source, help, small range fixes), plus the copies (skill file, README, CLAUDE.md).
- Bench: about 150 with tests.
