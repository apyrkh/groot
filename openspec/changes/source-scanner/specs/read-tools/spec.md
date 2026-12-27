# Spec Delta

## MODIFIED Requirements

### Requirement: lsp_hover output
`lsp_hover` SHALL print the hover text as plain text: markdown code fences and blank lines removed. Text over 1,500 characters SHALL be cut, with a line that says how many characters were cut. An empty hover SHALL print `no hover info for <symbol> at <line>:<col>`.

When the server's type definition of the name is exactly one place, and the outline symbol there is an interface (by the same labels as `outline`) with members, the hover SHALL be followed by a line `<N> members of <Name>, <file>:<line>` (the interface's own members as the server lists them; `1 member` for one; the name, because the type of a function name is its return type); when the interface inherits (the provider's interface head: in TS an `extends` outside the type parameters), the line SHALL be `<N> own members of <Name> <head>, <file>:<line>`, where `<head>` is the text between the name and the `{` of the body (`extends ButtonProps, Themed`, `<T> extends Plain`) with white space made one space and cut at 100 characters with `…` (no space before a head that starts with `<`), also with no own member, so the agent knows that more members come from the types it names; inherited members are not listed. Type parameters alone (`interface Box<T> {`) are no head. Only members after the body's `{` count, as in `outline` (a server may list the members of a type literal in the head), then one line per member in source order: two spaces, its 1-based line, two spaces, and its declaration (its lines joined, at most 10) with runs of white space made one space, no space after `(` or `[` and none before `)` or `]`, a comma before `)` or `]` dropped, cut at 120 characters with `…`, and ` …` added when the declaration spans more than 10 lines. Members that share a line SHALL print that line once. At most 30 members SHALL be listed; a line `… <M> more members, from line <L>` SHALL follow when more are cut. This applies to any interface, whatever its name. Several type places, a type that is not an interface, a type in a file the server does not hold, and a failed or timed-out request SHALL leave the hover as it is. The members come before the notes.

#### Scenario: Signature and docs
- **WHEN** the symbol is a documented function
- **THEN** the first line is the signature without fences, followed by the docs

#### Scenario: Long hover
- **WHEN** the hover text is longer than 1,500 characters
- **THEN** the output is cut and ends with `(… N more chars cut)`

#### Scenario: A props interface
- **WHEN** `groot hover TodoListProps` runs on an interface with five members
- **THEN** the output is the hover (`interface TodoListProps` and its doc), then `5 members of TodoListProps, src/TodoList.tsx:10`, then five lines such as `  12  items: Todo[];`, the same on both TS engines

#### Scenario: A value of an interface type
- **WHEN** the hovered name is a parameter `props: TodoListProps`
- **THEN** the hover of the parameter is followed by the members of `TodoListProps`

#### Scenario: An interface that extends others
- **WHEN** the hovered name is `props: CardProps` and `interface CardProps extends Base, Themed<string> { title: string; }` spans three lines
- **THEN** the hover is followed by `1 own member of CardProps extends Base, Themed<string>, src/card.ts:3` and the `title` line, the same on both TS engines

#### Scenario: Not one interface
- **WHEN** the type of the name is an object type alias, an intersection, an array, or an interface merged with a value (several places)
- **THEN** the hover is printed as before, with no member lines

#### Scenario: Many members
- **WHEN** the interface has 34 members
- **THEN** 30 member lines are listed, then `… 4 more members, from line <L>`
