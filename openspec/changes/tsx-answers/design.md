## Context

See proposal.md for why. Probe (2026-12-05) on a TSX fixture (a component with `useState`, `useRef`, a custom hook, `useEffect`, `useMemo`, `useCallback`, `const` and `function` handlers, JSX arrows, a `memo(...)` component, a class component), with tsgo 7.0.2 and typescript-language-server on TypeScript 6:

- **Both engines return the body of a function.** Under `TodoList`: `query`, `setQuery` (both from one `useState` line), `inputRef`, `debounced`, `useEffect() callback`, `visible` (child `useMemo() callback`), `handleToggle` (child `useCallback() callback`), `handleKeyDown`, `handleSubmit` (child `trimmed`), `total`, `visible.map() callback`. tsgo also lists every inline JSX arrow as `<function>`; ts-ls does not.
- **Kinds differ.** tsgo says `var` for every local, ts-ls `const`. The TS labeler fixes `const x =`; a destructuring (`const [a, setA] =`) did not match it, so the label was the LSP kind and the engines disagreed.
- **Order differs.** ts-ls sorts children by name, tsgo by position: `[v, setV]` came out as `setV, v` on ts-ls.
- **Why groot dropped them:** `toNodes` gave a node labelled `function`, `method` or `constructor` no children at all (`HAS_LOCALS`). A component (`function` or a function-valued `const`) is labelled `function`, so everything inside was gone, at any `--depth`.
- **Hover.** Both engines print `interface TodoListProps` and its doc only. An object type alias is already expanded by the server (`type FilterBarProps = { … }`); an intersection is not. `textDocument/typeDefinition` gives one place for the interface name and for a parameter of that type, several for `Todo[]` (the element and `Array`'s merged declarations) and for `HTMLElement` (interface and value), none for an intersection alias. Both engines agree.

## Goals / Non-Goals

**Goals:** handlers and state of a component in the default outline, with lines; members of an interface on hover; both engines equal.

**Non-Goals:** a page nothing imports; the JSX element as context; expanded types (`Omit<…> & X`); inherited members of an interface.

## Decisions

- **One generic body rule in the tool, one language detail in the provider.** `toNodes` asks the provider (`outlineLocal`) which symbols of a function body to keep; without the hook, named inner functions and methods are kept. A kept symbol's body goes through the same rule; a dropped symbol drops its subtree. `data.nodes` (for `at`) still keeps every local. Alternative: keep all named locals (generic, no provider hook). Rejected: in plain TS files every function would list every `const`; the outline of this repo's larger files would grow several times.
- **Hook calls are worth the React detail.** The probe shows that state (`const [a, setA] = useState()`), refs and memos are plain `const`s to the server: without knowing hooks, groot cannot tell them from `const total = items.length`. The evidence (40 hook calls in one file) is the main gap, so the TS provider keeps a local whose value is `use[A-Z0-9]…(` or `X.use…(`, and a `use…() callback` directly in a function body (an effect). The `use` naming rule is React's documented convention, and it lives only in the TS provider.
- **Default, no flag.** A top-level component is level 1, its handlers and hooks level 2: they show at the default `--depth 2`, also for a component wrapped in one call (`memo`, `forwardRef`). Handlers inside a class component method are level 3 and show `+N nested → --depth 3`.
- **Anonymous callbacks stay out.** `<function>`, `items.map() callback`, `then() callback` are noise for a jump target and tsgo-only in part; the TS provider drops them in a body (a name with `(`, `)` or `<`). A hook callback under a hook `const` (`useMemo() callback` under `visible`) is dropped: the `const` is the target.
- **One line for same-line siblings.** `const [a, setA] = useState()` is one line in the output (`const a, setA`); the header still counts symbols. Generic (same line, same label, no listed children); it also joins enum members on one line.
- **Source order within a line.** Children are sorted by line and then column before labelling, so ts-ls's name order no longer leaks.
- **Destructuring label.** The TS labeler takes the keyword before a `[`/`{` pattern that holds the name, also for a pattern split over lines, so tsgo and ts-ls both say `const`.
- **Enclosing names follow the outline.** `enclosingNamer` and `brief`'s kind use the same nodes: a use inside `handleSubmit` is now named `handleSubmit` (qualified `TodoList.handleSubmit` when the name is declared twice), not `TodoList`. More precise for the same cost; no existing golden changed. Only a function names a use inside a body: a kept hook `const` (`query`) does not, so a use on a `useState` line is still named by the component (review).
- **Members on hover by composition.** `typeDefinition` → exactly one place → `documentSymbol` of that file (borrowed, as `enclosingNames` does) → the node on that line labelled `interface` → its children. Generic for every interface, no name rule (owner). Text is the member's own first source line, not a hover per member (one request instead of N). Own members only: inherited members need the expanded type, which no standard request gives. Any failure leaves the plain hover (soft, as `brief`).
- **Cap 30 members.** Measured on the owner's local TS/TSX code: 1,724 interfaces, p50 4, p95 12, p99 24 members, max 38; props interfaces in TSX files: p99 15, max 17. 30 covers more than 99.5% in full; the rest gets `… N more members, from line L`.
- **Member line width 120.** A member line is its declaration, a member split over lines joined into one (up to 10 lines; ` …` after a longer one): no space after `(`/`[`, none before `)`/`]`, a trailing comma dropped (`onRemove(id: string): void;`); long function types are cut with `…`.

### Decisions without the user

- Owner: the two open points of step 2 (a page nothing imports, the JSX element as context) are out of this item: no framework folder heuristics; JSX context needs syntax, revisit after `web-structure`.
- Owner: members on hover are a generic rule for interfaces (object type aliases are already expanded by the server), not for names ending in `Props`. Cap with a clear `… N more` line, picked from real props types (30, see above).
- Owner: outline uses one generic rule (what a function contains); the React hook rule is a TS provider detail, chosen from the probe because state and memos are indistinguishable from other locals without it.
- Owner lean followed: handlers and hooks show at the default depth, no new flag.
- Mine: hover members also for a value whose type is one interface (`props: TodoListProps`), since `typeDefinition` gives it for free and that is the common way to reach props; several type places (arrays, merged declarations) give no members rather than a guess.
- Mine: a library interface (in `node_modules` inside the root) is listed like any other; files outside the root are not read.
- Review: the member header names the interface (`4 members of TodoListProps`): `typeDefinition` of a function name is its return type, so the list needs the name to be honest. Members on one line print that line once. A timeout of the extra requests keeps the plain hover. Hook values also after a default (`{ data = [] } = useQuery()`), a typed name (`cb: Ref<() => void> = useRef()`) and a chain (`api.post.list.useQuery()`); a name outside a pattern looks only at its own statement line, so code without semicolons does not borrow the next line's hook.
- Owner (review): a value made by a call around one function on its own line (`const X = memo((p) => {…})`, `forwardRef(function X() {…})`) shows that function's kept symbols as its own, one level up: wrapped components show their handlers at the default depth. Generic in `toNodes` (one child, labelled `function`, on the value's line, its name made up by the server or the value's own name), no wrapper names; not for `at`, which keeps the function's range. The TS labeler labels the inner `function X` of `const X = wrap(function X…` by its LSP kind, so it is not taken for the `const`. Side effect: `const doubled = xs.map((x) => …)` no longer lists its `map() callback`.
- Mine: Python and Java (frozen) get the generic default (named inner functions); the frozen Python tests pass unchanged; the Java goldens have no inner functions (its tests need a JDK and were skipped here).

## Risks / Trade-offs

- [Plain TS files get longer outlines where functions have inner functions] → named inner functions only. Measured on this repo's `src/` (94 files, default depth): 2,440 output lines before, 2,520 after (+3%); the largest growth in one file is 8 lines (`src/shell/shell.ts`, 126 to 134). Review (after the wrapper rule): 2,464 to 2,554 (+3.7%); large open-source files: a 2,714-line renderer 68 to 100 lines (its 32 inner functions), a 1,322-line module 162 to 171, an 890-line JSX renderer 56 to 59, a 790-line lint rule 29 to 35; no plain local listed. The 300-line cap is not reached.
- [A local named like a hook but not one (`useful()`)] → the rule needs an upper-case letter or digit after `use`; a false hit costs one line.
- [Enclosing names change in `refs`/`grep`] → more precise; the duplicate-name rule qualifies repeated handler names.
- [`typeDefinition` adds one request and one borrowed file to each hover] → only on success of the hover; soft failure.
