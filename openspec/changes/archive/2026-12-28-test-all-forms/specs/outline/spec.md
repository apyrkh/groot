# outline Specification Delta

## ADDED Requirements

### Requirement: Tests in a callback
A test entry inside a symbol that the outline leaves out (a callback such as `rows.forEach(…)`, a local) SHALL be listed in the place of that symbol. A made-up name of a callback around tests SHALL NOT be an entry.

#### Scenario: Tests in a loop
- **WHEN** `describe("sizes")` holds `[1, 2].forEach((n) => { test(`size ${n}`, () => {…}); })`, and the same loop stands at the top level
- **THEN** each `test(…)` is an entry, the first under `describe("sizes")`, and there is no entry for `forEach`
