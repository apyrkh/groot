# Design

## Context

Test entries come from the names of `textDocument/documentSymbol` (see proposal.md for the problem). A probe of the raw answers on 2026-12-27 showed for the callback of a table or conditional test:

- **tsgo:** a symbol `<function>` that starts at the callback, not at the call.
- **typescript-language-server:** a symbol `<function>` only when the callback holds other symbols; a leaf `test.each` has no symbol at all.

So renaming `<function>` cannot give the same outline on both engines.

## Goals / Non-Goals

**Goals:** the same entries and ranges on both engines; ranges from the server, not from bracket counting.

**Non-Goals:** `it.todo("later")` without a callback; one entry per table row; tests made in loops or by custom wrappers.

## Decisions

1. **`textDocument/selectionRange` gives the ranges.** groot finds candidate positions by a pattern (`<callee>.<maker>` at a word start), then asks for all of them in one request. Of the ranges that start at the candidate, the smallest call whose callee itself ends with `)` or a template is the test call, and that callee holds the table. In the probe both engines gave identical ranges for array, multi-line, template, `skipIf` and `describe.each` forms, and none for a candidate in a string or a comment. Alternatives: a text scan with bracket counting (regex literals and templates break it; `at` promises ranges without text heuristics); a TypeScript grammar for tree-sitter (a heavy dependency).
2. **Only when needed.** No candidate in the file: no request. The probe took 18 ms on tsgo and 246 ms on typescript-language-server, measured from the file's open, so it includes the first parse.
3. **Where it lives.** The provider finds candidates and turns a call's text into a name; core asks the server and places the entries in the symbol tree by range. The names of the test calls stay out of core code.
4. **Placing an entry.** The entry goes under the smallest symbol that holds it and takes the symbols inside its range. The symbols of the table are left out. A symbol without a real name for its callback is replaced by its children.
5. **One place for the symbols.** `at` and `grep` already read the entries of `outline`, so the step runs only there and the names cannot differ. `refs` and `brief` do not ask: they never show a test title as a name.
6. **Title limit 300, no option.** An agent does not know when to ask for a full title. The servers cut names at about 150 characters, so a cut title is read from the source.

## Decisions without the user

- The makers also include `for` (Vitest) and `if` (Bun), which have the same call form.
- The table is not in the name; the range holds it.

## Risks / Trade-offs

- [An alias such as `const cases = test.each(rows); cases("x", fn)` is not found] → accepted; it is rare.
- [`selectionRange` fails or is not supported] → the outline is printed without these entries, and a note names the lines (owner, 2026-12-27: an incomplete answer must say so).
- [Longer titles cost tokens] → 15% of the titles in the usage project pass 100 characters, and nearly all of them end before 150.
