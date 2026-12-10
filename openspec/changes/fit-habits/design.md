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
- **Several files and folders.** `outline` takes any number of paths.
  - A folder: its files at any depth that a provider with a language server claims (TS/JS), the provider's test files left out, ignored files left out (the file list of `grep`), in path order. A folder with none is an error line for that path. A test file can still be named.
  - Is a folder form needed when the shell expands `src/*.ts`? Yes: the habit is `rg "^export" src` (a folder, any depth), `**` needs `globstar` in bash, and a folder keeps tests out.
  - With more than one file the default depth is 1. `--depth` given wins.
  - Sections are separated by an empty line, each with its own header and notes.
  - Budget: the sum of entry lines of all sections is at most 300 (`OUTLINE_MAX_LINES`). The first file is always shown (with its own cut). A file that does not fit whole ends the answer with `+K more files → --offset N` (N is the index of that file). Files after the budget are not asked, so a big folder costs only the files shown.
- **`--exports`.** Each file shows only its exported top-level entries and its re-exports, depth 1, header `<file> — N exports`. In a several-file answer, files with no exports print no section; one last line counts them: `(N files with no exports)`. With one file: `<file> — no exports`. `--exports` with `--depth` is a usage error (`--exports and --depth cannot be used together`).
  - Size: `src/tools` of this repo (26 files, 134 `^export` lines) gives about 160 lines, about 1,300 tokens, against about 2,500 tokens for `rg "^export" src/tools`.
  - Alternative: no flag, `--depth 1` with marks. Rejected: on a folder the non-exported helpers double the output, and the question "what does this package export" is the habit (139 calls by 90 agents).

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

- **Block.** Same header. The intro drops "use it when you know a symbol name" and says to use groot in place of `cat`, `sed -n` and `rg` on code. Then five swap lines, the command lines (one per command; `def` folds `--no-body`, several names and `--type` into one line; `rename` and `mv` show `[--dry-run]`), then three fact lines and `--help`. Every command stays, also `brief`, `hover` and `impl` (owner's decision). No project names, no counts.
- Old and new, side by side:
  - Old: 22 lines, 584 tokens (o200k_base).
  - New: 24 lines, about 596 tokens. Budget stays 620.
- The old block is `skills/groot/shell-instructions.md` on `main` (after `shell-only` and `trust-fixes`). The new one:

  ```
  ## Code navigation: `groot` (on PATH)
  `groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). Use it in place of `cat`, `sed -n` and `rg` on code, in subagents too:
  - `rg -n X -A20 a.ts`, or `cat a.ts` for one function → `groot def X`
  - `sed -n 120,160p a.ts` after a hit or a stack trace → `groot at a.ts:140`
  - `rg "^export" src` → `groot outline src --exports`
  - `rg "it\(|test\(" a.test.ts` → `groot outline a.test.ts`, then `groot at a.test.ts:<line>`
  - `rg X src -g '!*.test.*'` → `groot grep X src` (tests are left out unless `--tests`)
  Commands:
  - `groot def <name> [<name> …]` - the source of a function, class or type; `--no-body`: only where; `--type`: the type of a value
  - `groot impl <name>` - the implementations of an interface or a method
  - `groot at <file>:<line>` - the function, member or test around a line; in a long one, a window
  - `groot grep <pattern> [<path> …]` - text search; each hit under its function, with the line range
  - `groot refs <name>` - every use, with its function
  - `groot brief <name>` - signature, doc line, ref count and callers; `--body` adds the source
  - `groot hover <name> <file>:<line>` - the type and the docs of a name, also a local
  - `groot outline <file|folder> …` - symbols with line numbers, exports, test titles; `--exports`: exports only
  - `groot symbols <query>` - symbols by a part of the name
  - `groot check <file> …` - errors and warnings, after an edit (instead of `tsc`)
  - `groot rename <old> <new> [--dry-run]` - rename the real symbol in every file
  - `groot mv <from> <to> [--dry-run]` - move a file and update every import
  - Output is already capped, and a cut says how to read the rest: no `| head`.
  - Several matches: one ready command per match (exit code 2); run the right one.
  - Several commands fit in one shell line: `groot def A; groot refs B`.
  - `groot --help` - all options
  ```
- The swap for `rg -n X -A20` is the most frequent hand-made `def` (374 calls); `sed -n` after a hit is the largest habit; the test-exclusion glob was in 462 `rg` calls. The `| head` fact answers 346 of 866 groot commands that were piped.
- **Source.** `src/guide.ts` gets `INSTRUCTION_SWAPS` and `INSTRUCTION_FACTS` beside `INSTRUCTION_LINES`; `renderInstructions` prints intro, swaps, `Commands:`, lines, facts, `--help`. The test that every line is a command that runs also takes the groot side of each swap.
- **`--help`.** New usage of `at` and `outline`, and one footer line: `Output is capped: a cut line says how to read the rest, so | head is not needed. Several groot commands can share one line with ;.` Today's help is 41 lines; the limit is 45.
- **D11 text.** Item 4 said `brief`, `hover` and `impl` leave the block and that the block gets shorter. The owner kept every command; with the swaps the block is about the same size. The item text is changed to say so, in this change.
- The groot block in the owner's global CLAUDE.md is updated by the owner after the release (it is not in the repo).

### Version

`package.json` 0.10.0; "Release notes 0.10.0" above "Release notes 0.9.0" in `docs/project-context.md`, in the form of 0.9.0 (one line what, then New, Changed (breaking output), How to move). The status line at the top and D11 item 4 are marked built.

### Decisions without the user

- A: the window is 20 lines each side, widened to a whole inner block of at most 80 lines; no flag; window lines are numbered, whole bodies are not.
- A: the head is at most 3 lines (first line to the name line).
- B: export data from the source in the TS provider (the servers do not give it); re-exports are entries, not followed.
- B: a folder means any depth, TS/JS only, tests and ignored files left out, no `--tests` for `outline` (a test file can be named).
- B: default depth 1 with several files; one 300-line budget; paging by file with `--offset`.
- B: `--exports` is a flag (the "what does this export" question); with `--depth` it is a usage error.
- C: the server's callback names, label `test`, ranges only on test entries, titles cut at 100 by groot, hooks included, any depth without `--depth`; `.each` waits.
- D: the intro and the facts as above; `Commands:` as one sub-header; the D11 text follows the owner's "keep every command".

## Risks / Trade-offs

- [A: numbered lines in a window and unnumbered lines in a whole body] → the header says which form; numbers are needed only where lines are missing.
- [A: a window inside a JSX tree may start or end inside an element] → the gap lines give the ranges; another `at` or the cut line gets more.
- [B: text rules miss `export` inside comments or strings, or odd forms (`export const { a, b } = obj`)] → those names are just not marked; a fixture lists the forms that are covered. The marks never change which symbol a command picks.
- [B: dropping the servers' export-list entries is a visible output change] → alpha; both engines now agree.
- [B: a folder of 500 files] → only files up to the budget are asked; the rest are paged.
- [C: a call named `it`/`test` in application code is shown as a test entry] → rare, and still a real block with its range.
- [C: the server cuts long titles at about 150 characters] → groot cuts at 100 first, so the text is the same on both engines.
- [Spec deltas] → `shell-only` modified `Commands`, `Flags` and `agent-guide`; `trust-fixes` modified read-tools `lsp_definition output`. Both are archived on `main`; the deltas here were checked against `openspec/specs/` after the rebase and start from those texts.

## Size

About 900 to 1,100 lines with tests.
- A: about 120 in code (window choice, `formatAt`), goldens for TS and JSON windows.
- B: about 300 (provider hook and TS rules, marks and re-export entries, several paths, folder listing, budget and paging, `--exports`), plus fixtures. B is the biggest part.
- C: about 100 (keep rule, label and name, ranges, depth rule), goldens on both engines.
- D: about 80 (guide source, help), plus the copies (skill file, README, CLAUDE.md).
- No part needs a cut to ship. If one is needed, the cut line is the folder form and paging of B (several files by name still work): it is the largest piece.
