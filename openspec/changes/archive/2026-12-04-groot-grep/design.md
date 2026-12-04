## Context

`groot at <file>:<line>` finds the smallest named symbol around a line from the `outline` tool's data (document symbols, locals kept). `groot refs` prints a file line, then hits with their enclosing function. `scanTree` lists a root's source files for the provider, git-aware since #88. A one-shot shell process has a larger load budget (`SHELL_LOAD`: 200 open documents, 100 files per step).

## Goals / Non-Goals

**Goals:** a text search that needs no `rg`; each hit in a TS/JS file under its enclosing symbol, from the server, never from text heuristics; size control that drops nothing silently; pure formatters with goldens.

**Non-Goals:** multi-line matches (`rg -U`), context lines (`-A`/`-B`/`-C`), globs (`-g`), replacing text, structure for Python or Java, any MCP change, a verdict on the value of the command.

## Decisions

- **Enclosing symbol.** `enclosingSymbol` of `groot at`, on the `outline` tool's data, once per file. So `groot at <file>:<line>` of any hit names the same symbol. A line in no symbol is `top level` (imports, top-level statements, a JSDoc block above a function: the server's range starts at the declaration). A file whose outline fails gets no symbols and a note; no hit is put under a symbol the server did not give.
- **Output form: a header per symbol.**

  ```
  32 hits in 8 files
  src/utils/url.ts
    function getPath (lines 109-150)
      109: export const getPath = (request: Request): string => {
    function getPathNoStrict (lines 170-175)
      170: export const getPathNoStrict = (request: Request): string => {
      171: const result = getPath(request)
  -- not TS/JS: text only --
  jsr.json
    8: "exports": {
  +12 more hits in 4 files → offset=50, or narrow with a path
  +111 hits in 5 test files left out: add --tests
  ```

  The header gives the exact `sed -n a,bp` range and the kind and name; each hit line gives the line for `groot at <file>:<line>`. Many hits in one function cost one header. The parent is named without its range (`in class Hono`): one `groot at` away, and it would repeat on every header. Groups are in the order of their first hit; hits inside a group are in line order.
- **Hit lines.** `<line>: <text>`, the line trimmed and cut to 100 characters (the `refs` snippet size); when the first match ends past that, the cut starts 30 characters before the match with `…`. No column: `groot at` and `sed -n` take a line, and `rg -n` agents read lines. A hit is a line with a match (several matches on one line are one hit), as `rg -n` prints them.
- **Non-code files are searched by default.** A config key, a route or a domain word lives in JSON, YAML and Markdown too; leaving them out would make "no hits" a lie for the agent's question. They come after the TS/JS files, after the line `-- not TS/JS: text only --`, as `  <line>: <text>`. Python and Java files are text files here (D9: TS/JS only).
- **Files.** `scanTree` with a new option `others`, which also lists the kept files the provider does not claim (they count toward the 50,000-file walk limit). So `grep` sees the same files as every other groot scan: in a git work tree, tracked plus untracked-not-ignored, without `node_modules`, `dist`, `build`, `coverage`. A file named as an argument is searched even when ignored (as `rg`). A folder argument with no kept file under it is an error, not "no hits".
- **Pattern flavor.** JavaScript `RegExp` with the `u` flag. With `u`, ripgrep-only syntax fails instead of silently meaning something else (`\A` would match `A` without `u`; `(?i)` is a syntax error). The error line names the flavor and the way out: `invalid pattern "<p>": <reason>; groot grep takes a JavaScript regex (no (?i): use -i; no \A or \z: use ^ and $; -F for a literal)`. `-w` wraps the pattern in Unicode word bounds (letters, digits, `_`, as ripgrep). Matches are per line (`^` and `$` hold per line); a whole-text check with the `m` flag skips files with no match fast, except for patterns that look around, where a line's edge may differ.
- **Time bound (review change).** A JavaScript regex can backtrack for ever on a short line (`(a+)+$` on 40 `a`s hangs node), and the main thread cannot stop it. The search runs in a worker thread (`Runtime.startWorker`; `searchTexts` is self-contained and sent as source), 64 files per message, and is stopped after 10 s of worker time in all (reads do not count); the error names backtracking and `-F`. Before the language server starts, so nothing else is left running. Worker start costs about 20 ms per call.
- **Folders groot skips (review change).** The tree scan leaves out the provider's folders (`dist`, `build`, `coverage`, `node_modules`) even when git keeps files there: hono keeps its build scripts in `build/`. In a git work tree the search reads those files too (git lists them; no extra walk), shows them only when a path argument names the folder, and otherwise prints `+<n> hits in <m> files under build left out (a folder groot skips): add it as a path`. Without git they are not listed, as in every groot scan. Past 1,000 such files in scope (a committed `dist`, a vendored `node_modules`) they are not read; the note then counts files: `(<n> files under <folders> not searched (a folder groot skips): add it as a path)`.
- **Lines (review change).** A final line break starts no empty line (`^$` and `a*` gave one phantom hit per file), and a BOM is cut before the whole-text pre-check (`^x` missed line 1). `\r` alone ends a line, as the language server counts lines, so line numbers agree with `groot at`; `rg` counts such a file as one line.
- **Speed and bounds.** Files are read 64 at a time; files over 8 MB are not read (a note gives the count); binary files (a NUL byte) are not shown (a note gives the count of those that match and names up to 3; so does the note for large files); the walk limit is 50,000 files (a note when reached). Outline calls: the first one alone (it starts the server), then 8 at a time.

## Decisions without the user

- **Tests left out by default, `--tests` to include.** Most text-search hits in a repo are in tests (hono: 111 of 143 for `getPath`), and the agent searching a domain term wants the code first. The left-out count is one line: `+<n> hits in <m> test files left out: add --tests`. Test files are the provider's `isTestFile` (`*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/`), the rule the ranked list already uses, moved to its own hook. A file named as an argument is always searched. With `--tests`, test files come after the other files of their section.
- **Default scope is the working directory**, as `rg`; paths are shown from it. The workspace root is only where the scan runs.
- **No hits: exit 0, stdout `no hits`** (review change). The builder chose grep's exit 1; the review changed it: groot's one rule is 0 answer, 1 error, 2 list, and "no hits" is an answer. An agent's shell tool reports any non-zero exit as a failed command (and may cancel calls run beside it), so exit 1 for a valid answer reads as an error; with 1 for both, the code tells nothing. `--offset` past the end is exit 0 too, as `refs`.
- **Default limit 50 hits.** A page of 50 hits with headers is about 1,000-1,900 tokens on hono and typescript-eslint; `refs` uses 100, but its hits are already one symbol's uses. `--files` pages by file with the same limit.
- **Structure bound: 100 files** (`SHELL_LOAD.dependentFiles`, the files one step may open). With the default limit, a page has at most 50 files, so the bound matters only with a larger `--limit`; the note says how many files were shown without symbols.
- **`--` ends the flags**, so a pattern may start with `-`. **`-n` is accepted** by `grep` and does nothing (lines are always numbered): agents type `rg -n` by habit. Short flags are known to `grep` only; `groot refs -n` stays `unknown flag "-n"`.
- **Help: 28 lines** (the limit): one form line, one example, one flavor line; the exit line names "no hits". **Block: 442 tokens, budget 450** (allowed up to 480).

## Risks / Trade-offs

- Symbols cost a language server start and one open per file with hits. On typescript-eslint, a page of `const` hits spread over 36 fixture files took 3.1 s and 1 GB of peak memory (each fixture is a project of its own for tsgo). `--files` and a narrower path avoid it.
- A JSDoc comment above a function is `top level`, because the server's range starts at the declaration. Same range as `groot at` and `def`.
- `rg` skips hidden files; groot's scan keeps what git keeps, so `.github/` is searched. Counts can differ from `rg` by those files.
