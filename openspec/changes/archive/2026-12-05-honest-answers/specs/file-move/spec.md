## ADDED Requirements

### Requirement: Text mentions in files no server reads
`lsp_move_file` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the pattern of "Text mentions not updated" (the old module path; on a pure move also the old name alone in files inside the old folder, as the search after a move with no edits does, since no server edits these files), scanned before the write, with the wording `(also <N> text mentions in <M> <exts> files, not checked, not updated)`, after the `text mentions not updated` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them.

#### Scenario: Importers in Astro files
- **WHEN** `src/lib/date.ts` is imported by 2 TS files and 2 `.astro` files, and `groot mv src/lib/date.ts src/util/date.ts --dry-run` runs
- **THEN** the 2 TS importers are listed as edits and the output ends with `(also 2 text mentions in 2 .astro files, not checked, not updated)`

#### Scenario: A sibling Vue file
- **WHEN** `src/store.ts` is imported as `./store` by `src/App.vue`, and `groot mv src/store.ts src/lib/store.ts` runs
- **THEN** the output ends with `(also 1 text mention in 1 .vue file, not checked, not updated)` and `src/App.vue` is not edited
