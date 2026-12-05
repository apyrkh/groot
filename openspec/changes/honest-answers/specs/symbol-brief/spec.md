## ADDED Requirements

### Requirement: Text mentions in files no server reads
`symbol_brief` SHALL add the note of read-tools "Text mentions in files no server reads" for the symbol name, with the same scan and the same wording, after its other notes and before the warming note.

#### Scenario: Brief of a name used in Vue files
- **WHEN** `useCart` is declared in `src/cart.ts` and named in 2 `.vue` files
- **THEN** `groot brief useCart` ends with `(also 2 text mentions in 2 .vue files, not checked)`
