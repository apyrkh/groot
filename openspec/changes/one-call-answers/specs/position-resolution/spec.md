## ADDED Requirements

### Requirement: Name in a file without line
When `line` is not given, `symbol` SHALL be required and SHALL name a symbol declared in `file`. The candidates SHALL be the nodes of the file's `outline` tree (all depths; provider labels; no locals of functions) whose qualified name (container names and its own name, joined with `.`) ends with `symbol` at a `.` boundary. When exactly one candidate's qualified name equals `symbol`, it SHALL be the only candidate. Then:

- One candidate: the position SHALL be the start of the candidate's name (its `selectionRange` start), with no note.
- Several candidates: the call SHALL fail (`isError: true`) and SHALL NOT pick one. The first line SHALL be `<symbol>: <N> declarations in <path> — pass line, or Class.name`, followed by one line per candidate, in line order: `  <line>  <kind> <qualified name>`.
- No candidate, but the name occurs as a whole identifier in the file text: the call SHALL fail with `<symbol> is not declared in <path>; it occurs on lines <a>, <b>, … — pass one as line` (at most 10 lines, then `+K more`).
- No candidate and no occurrence: the call SHALL fail with `<symbol> is not in <path>`.

`column` or `occurrence` without `line` SHALL be an error that says they need `line`. A call with neither `line` nor `symbol` SHALL be an error that says to pass `line`, or `symbol` alone. When the server has no `documentSymbol` support, a call without `line` SHALL be an error that says to pass `line`. With `line` given, resolution SHALL be unchanged.

#### Scenario: Unique name
- **WHEN** `file` declares one function `mergePath` and the call has `symbol: "mergePath"` and no `line`
- **THEN** the position is the start of that declaration's name

#### Scenario: Repeated name
- **WHEN** `file` declares methods `invoke` in classes `Context`, `Command` and `Group`, and the call has `symbol: "invoke"` and no `line`
- **THEN** the call fails, the server gets no request other than `documentSymbol`, and the answer lists the three methods with their lines

#### Scenario: Qualified name
- **WHEN** the same file and `symbol: "Context.invoke"`
- **THEN** the position is the start of `Context.invoke`'s name

#### Scenario: Exact chain wins
- **WHEN** `file` declares a const `basicAuth` that holds an inner function also named `basicAuth`, and `symbol` is `basicAuth`
- **THEN** the outer `basicAuth` is used

#### Scenario: Imported name
- **WHEN** `file` only imports and calls `compose`, and the call has `symbol: "compose"` and no `line`
- **THEN** the call fails and lists the lines where `compose` occurs

#### Scenario: Column without line
- **WHEN** the call has `column` and no `line`
- **THEN** the call fails with a one-line error that `column` needs `line`
