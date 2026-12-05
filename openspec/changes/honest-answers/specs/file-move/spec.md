## ADDED Requirements

### Requirement: Text mentions in files no server reads
`lsp_move_file` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the pattern of "Text mentions not updated" (the old module path), scanned before the write, with the wording `(also <N> text mentions in <M> <exts> files, not checked, not updated)`, after the `text mentions not updated` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them.

#### Scenario: Importers in Astro files
- **WHEN** `src/lib/date.ts` is imported by 2 TS files and 2 `.astro` files, and `groot mv src/lib/date.ts src/util/date.ts --dry-run` runs
- **THEN** the 2 TS importers are listed as edits and the output ends with `(also 2 text mentions in 2 .astro files, not checked, not updated)`
