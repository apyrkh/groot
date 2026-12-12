## Context

See proposal.md for the evidence. Relevant code today:

- `outlineText` (`src/tools/format/outline.ts`) prints `<line>  <entry>`; only test entries print `<start>-<end>`. Every `OutlineNode` already has `startLine` and `endLine`.
- `toNodes` (`src/tools/outline.ts`) leaves out locals only under a symbol labelled `function`, `method`, `constructor` or a test. `tsOutlineLabel` labels a `const` as `function` through the regex `FUNCTION_VALUE`, which allows one level of nested parentheses and reads 20 lines (`VALUE_LOOKAHEAD`). `const Lead = ({ a, b }: { onDone: (() => void) | undefined }) => {` and a 22-line props list both fail it, so the symbol stays `const` and all its children are listed (`var role`, `function <function>`, `property borderColor`).
- CSS already groups more than 10 custom properties into one entry (`collapse` in `src/providers/web/css.ts`).
- `groot def` reads its arguments with `nameGroups`; `brief` uses the one-name path `one(…)`, where a second argument is a place.

## Goals / Non-Goals

**Goals:** the agent reads a symbol from the outline without guessing its end; a component file's outline shows its shape, not its locals; `brief` accepts what `def` accepts.

**Non-Goals:** a new depth or filter flag for `outline`; grouping members of interfaces, classes, types or enums (they are a type's content); a `typecheck → groot check` swap line (a project typecheck also finds errors in files that were not named, `check` does not replace it); several names for `refs`, `impl`, `hover`, `rename` (their paging and write flags are per target); object-literal keys in `def`/`refs` (one case in the scan).

## Decisions

1. **Range form.** `<line>-<endLine>  <entry>` when `endLine > line`, else `<line>  <entry>`. `line` stays the line of the name (the spec's sort key and what `sed -n` should start from). Siblings joined on one line (`const a, setA`) print no range. The rule is in the shared formatter, so CSS, HTML and JSON entries get it too. Alternative: `(lines a-b)` after the name, as `grep` prints it: longer, and test entries already use `a-b` in front.
2. **CSS group line.** The group's name becomes `<n> custom properties`; its range now comes from decision 1. Otherwise the range would be printed twice.
3. **Function value by scanning, not by one regex.** After `=` (and an optional type before it), skip `async`, then accept `function`, or an optional `<…>` list, then a parenthesised list matched by counting brackets (strings and template literals skipped), then an optional return type, then `=>`; or a single identifier and `=>`. Read up to 80 lines. The same helper serves members (`name = (…) => {}`), which use `FUNCTION_VALUE` today. Alternative: ask whether the symbol has children that look like locals: not reliable (a function with no locals).
4. **Property groups.** In `toNodes`, without `keepLocals`: a node labelled `const`, `let` or `var` with more than 10 direct children labelled `property` gets one child `<n> properties` in the place of the first, holding them (label empty, the name is the whole entry, range from the first to the last). Other children stay. The limit 10 is the CSS limit. `at` and `grep` read the `keepLocals` nodes and still name the property. The rule uses only LSP kind labels, so it is in tool code. Alternative: hide the properties with no line: the agent would not know they exist.
5. **`brief` with several names.** Same reading of arguments as `def` (`nameGroups`), one answer per name joined as `def` joins them, the same exit code rule, `--body` for all. One language server start for all names.
6. **One-name commands.** For `refs`, `impl`, `hover`, `rename`: when the argument after the name is not a place by its text (`isPlace`) and no file of that name exists, the error is one line that says the command takes one name and to run it once per name, in place of `file not found`. Wording in the shell's wording module.
7. **Instructions.** Swap line 2 becomes `` `rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) → `groot def X` ``. The `outline` command line says `symbols with line ranges, export marks, test titles; …`. The block stays inside its budget (agent-guide "Block budget"); shorten another line if needed.

## Decisions without the user

All seven decisions above were made by Claude as product owner on the user's "continue in yolo" (2026-12-12). None changes a locked decision: shell only, TS/JS only, never guess, declaration first all stay.

Made while building (Claude, 2026-12-12):

- **Scanner limits.** The function-value scanner skips strings, template literals (without nesting inside `${…}`) and comments; `<…>` counts as brackets only in type parameters and types, and the `>` of `=>` never closes one. A member needs `=`: `run: () => 1` in an object literal stays a property, as before (the same text is a type in an interface). The 80-line read is only for function values; patterns and hook values keep 20 lines. A type before `=` ends at a line break outside brackets unless the line ends in `|`, `&`, `:`, `,` or `=>` or the next line starts with `|`, `&` or `=` (found in review: in code without semicolons, `state: State` followed by `handleClick = () => {}` was read as a method).
- **Group entry.** The `<n> properties` entry counts as one symbol in the header, like the CSS group; its properties are in the `+N nested` line. Its range starts at the line of the first property's name and ends at the last line of any of them.
- **`at` on a grouped key.** `at` reads every symbol and skips keys of an object literal (existing rule), so on a style key it names the variable (`const styles`), as before the group. The spec sentence says "as without the group" instead of "name the property".
- **One-name error text.** `groot <cmd> takes one name, and <arg> is no file or place; run groot <cmd> once per name`. It is checked before the name search, so no server starts for it.
- **`brief` place hint.** `brief` resolves names as `def` does, also its hint for a file without `./` (`fileHint`).
- **Block budget.** The new swap line costs 7 tokens more; to stay at 620, three lines are shorter (`at`: "(a window in a long one)"; `grep`: "hits under their function, with ranges"; `hover`: "type and docs of a name"; the cap fact: "Output is capped; …"). The `brief` command line in the block keeps one name (`--help` shows the several-name form).
- **CSS test.** The fixture theme holds 12 custom properties, so the test checks `2-13  12 custom properties`; the spec scenario keeps the 98-property example.

## Risks / Trade-offs

- [Every outline golden file changes] → regenerate, and read the diff: only ranges, the group lines and the fixed labels may change.
- [A range adds about 4 characters per multi-line entry] → accepted; it removes a guessed read.
- [The scanner may label a non-function as a function] → it requires `=>` or `function` right after the matched list; unit tests for an object value, a call, a parenthesised expression, a generic arrow, an arrow returning an arrow.
- [A server range that ends before the name's line] → `endLine` is already widened to the name's line; no range is printed then.
