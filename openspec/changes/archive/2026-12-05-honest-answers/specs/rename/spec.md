## ADDED Requirements

### Requirement: Text mentions in files no server reads
`lsp_rename` (applied or `dryRun`) SHALL add the note of read-tools "Text mentions in files no server reads" for the old name, scanned on the text before the write, with the wording `(also <N> text mentions in <M> <exts> files, not checked, not renamed)`, after the `text mentions not renamed` block and before the other notes. It SHALL NOT edit those files and SHALL NOT refuse because of them.

#### Scenario: Dry run in an Astro project
- **WHEN** `groot rename formatDate formatDay --dry-run` runs and 3 lines of 2 `.astro` files name `formatDate`
- **THEN** the output lists the TS edits and ends with `(also 3 text mentions in 2 .astro files, not checked, not renamed)`
