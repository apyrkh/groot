# Tasks

Each fix starts with a test that fails on 0.15.x, on tsgo and ts-ls.

- [ ] 1.1 A declaration on the line of an import. Verify: `def`, `outline` and `refs` find it; import bindings stay out.
- [ ] 1.2 The header for uses outside every test. Verify: goldens.
- [ ] 1.3 Names in strings of tests. Verify: a call in a string, a template, a comment, a test title, and a name with no references at all.
- [ ] 1.4 Order of matches. Verify: a script outside every config comes after `src/`, tests stay last; in a repo without a config the order is as before.
- [ ] 1.5 Uses of another symbol after a rename. Verify: two interfaces with one member name; an untyped call stays a text mention; a server that fails or gives no answer changes nothing; more than 200 places.
- [ ] 2.1 Time of `rename` on a large repo with many mentions, against main. Verify: at most 10% more.
- [ ] 2.2 `--help` for a list of names; CHANGELOG; version 0.16.0. Verify: `bun run verify` is green.
- [ ] 2.3 Write the time of this item, by step, into D13 of `docs/project-context.md`: it is the first item built with `faster-flow`.
