## Context

The `groot` command resolves names through the tool core and prints the tools' text. `def` prints a header `name → path:line:col (lines a-b)` and the body (2-space prefix, cut at 60 lines). `outline` asks `textDocument/documentSymbol` and labels symbols through the provider's `outlineLabel`; it drops the locals of functions.

## Goals / Non-Goals

**Goals:** `groot at` from document symbols, with no text heuristics for the range; several names in `def`, in one process and one language server start; both under the existing rules (never pick, one error line per failure, pure formatters, golden tests).

**Non-Goals:** several targets for `refs`, `rename` and `mv`; MCP changes; automatic widening of a small symbol.

## Decisions

- **Data from `outline`.** The `outline` tool returns `data: { path, lines, nodes }` where `nodes` keeps the locals of functions (`toNodes(..., keepLocals)`). The shell picks the symbol from it, so the provider's labels apply and the MCP text stays as it is. One `outline` call per file, shared by all places in that file.
- **Which symbols count.** The smallest range that holds the line, walking down the tree (overlapping siblings: the smallest wins). A symbol counts unless it has no name (a server name in angle brackets, `<function>`) or it is a value (not a function, method, constructor, class, interface, type, enum or namespace) inside a function or inside a value: so locals and the properties of an object literal do not count, and a top-level variable and a class field do. This works on LSP kinds and the provider's labels, not on the text.
- **Header.** `<file>:<line>[,<line>…] → <kind> <name> (lines a-b) in <kind> <name> (lines c-d)`. The file is echoed as typed, so several answers are easy to match. The `in …` part names the next symbol that counts around it, absent at the top level. Then the body as `def` prints it (`bodyLines`); with `--no-body`, the source line of the name, as `def --no-body`.
- **Separation.** Answers of a call with several targets are separated by one empty line. Each answer starts with an unindented header (`at`: the place; `def`: `name →` or the list header), so the block boundaries are clear without a separator line.

## Decisions without the user

- **A tiny symbol is still the answer.** A one-line arrow function inside a big function gives the arrow (for example `src/store.ts:11 → function clean (lines 11-11) in method add (lines 9-13)`). Why: "smallest" is a rule the agent can predict; any widening rule ("at least N lines", "skip callbacks") is a heuristic that is wrong somewhere else (a one-line method in a class is exactly what the agent wants). The header names the parent and its range, so the way out is one more call: `groot at <file>:<c>` or `sed -n c,dp`. Callbacks that the server names (`it('x') callback`, `handler() callback`) count, which makes `at` useful in test files, where most lines are inside `describe`/`it` callbacks.
- **`:column` accepted.** `groot at file:12:5` (a stack-trace place) drops the column. No cost, and stack traces print it.
- **The file rule of `def` has a third clause.** The user's rule: after a name, an argument is a file when it has a path separator or names an existing file. Added: or it ends in an extension a language provider takes (`.ts`, `.js`, …; `LanguageProvider.languageIdFor`, through `ShellDeps.isSourceFile`). Without it, `groot def run nope.ts` would turn a missing file into a second name and lose today's `file not found: nope.ts`. A dotted name never ends in such an extension in practice (`Class.ts` as a member named `ts` is the cost). The first argument is always a name; a file after a file is a usage error before any call.
- **Several error lines.** `ShellOutput.stderr` may hold several lines; the bin prefixes each with `groot: `. A call with one target keeps exactly one line.
- **Budgets.** The block is 401 tokens (o200k_base), the budget 410 (the user allowed up to 450). `--help` is 28 lines, the limit 28.

## Risks / Trade-offs

- A server that lists a symbol's range without its leading comment: the comment line is "top level". Same range as `def` prints, so the two agree.
- An agent may read several symbols' bodies at once with `at` where `sed -n` of a window would be smaller; the measured totals on 5 real hits favour `at` (1482 against 1976 tokens), but single hits can be larger (a whole 100-line function against a 60-line window).
