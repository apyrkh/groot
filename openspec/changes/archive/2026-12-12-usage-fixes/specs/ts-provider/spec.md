## ADDED Requirements

### Requirement: Function values with a long parameter list
A `const`, `let` or `var` (and a class member assigned with `=`) whose value is a function expression or an arrow function SHALL be labelled `function` (a member: `method`) whatever the shape of its parameter list: brackets nested to any depth (`({ a }: { onDone: (() => void) | undefined }) =>`), type parameters, a return type, `async`, and a list that spans up to 80 lines. A value that is not a function (an object, a call, a parenthesised expression not followed by `=>`) SHALL keep its keyword label. A key of an object literal (`run: () => 1`) stays a property. Both TS engines SHALL give the same labels.

#### Scenario: Arrow component with typed, destructured props
- **WHEN** a TSX file declares `const Row = ({ item, onDone }: { item: Item; onDone: (() => void) | undefined }) => { const t = useT(); const n = 1; function press() {} return <View onLayout={() => {}} />; }` with the parameter list split over 25 lines
- **THEN** the outline lists `function Row` with `const t` and `function press` under it, and no entry for `item`, `onDone`, `n` or the JSX arrow, on both TS engines

#### Scenario: Not a function
- **WHEN** a file declares `const a = (b + c) * 2`, `const o = { run: () => 1 }` and `const r = make(() => 1)`
- **THEN** `a`, `o` and `r` are labelled `const`
