## Why

Two answers are thin on TSX files (Part B, step 2; D10 item 2):

1. `outline` of a component file hides what the component holds. A 568-line component file gave 6 lines; its 40 hook calls and 11 inner handlers were not shown, also with `--depth 3`. Both engines report them; groot drops every symbol inside a function body.
2. `hover` on a named interface (a props interface) prints only `interface TodoListProps`. The members are what the agent asked for.

## What Changes

- **BREAKING (output).** `outline` shows what a function, method or constructor contains, by one generic rule: its named inner functions (handlers), at any depth, each with the same rule for its own body. Other locals stay out.
- The TS provider adds one language detail to that rule: a local whose value is a React hook call (`const [query, setQuery] = useState("")`, `const visible = useMemo(…)`), and a hook call with a callback as a statement (`useEffect(() => …)`), are part of the outline. Anonymous callbacks (`<function>`, `items.map() callback`) are not.
- The TS provider labels a name of a destructuring pattern by its keyword (`const`), so tsgo and typescript-language-server agree.
- Sibling symbols with the same line and label and no children are printed on one line: `36  const query, setQuery`.
- Siblings declared on one line keep their source order (both engines).
- `hover` lists the members of an interface when the type of the hovered name is one interface (the interface itself, or a value of that type): one line per member with its line and its declaration text, at most 30, then `… N more`.
- Enclosing names (`refs`, `grep`, `brief` callers) and `brief`'s kind follow the outline: a use inside a handler is named by the handler.
- Out of this change (owner's decision): a page that nothing imports; the JSX element as context for `at` and `grep`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `outline`: what a function body shows; one line for same-line siblings.
- `read-tools`: `lsp_hover` lists interface members.

## Impact

- Code: `src/tools/outline.ts`, `src/tools/format/outline.ts`, `src/tools/hover.ts`, `src/tools/format/hover.ts`, `src/providers/types.ts`, `src/providers/ts/outline.ts`, `src/providers/ts/index.ts`.
- Goldens: outline goldens with inner functions or same-line siblings; new TSX goldens for outline and hover on both engines.
- No new dependency. Standard requests only (`documentSymbol`, `typeDefinition`, `hover`).
