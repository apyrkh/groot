## MODIFIED Requirements

### Requirement: Output format
The first line SHALL be `Fixed imports in N file(s) (applied)`, or `Would fix imports in N file(s) (dry run, nothing written)`, where N counts files with a change. Then one section per named file, in path order, with the path relative to the root on its own line and, indented, only the lines that apply:
- `added: <name> (<module>), ...` (`would add:` for a dry run);
- `removed unused: <name>, ...` (`would remove unused:`);
- `several candidates, not added (write the import you want):` then one line per name: `<name> (line L): <module>, <module>, ...`, at most 4 modules and `+K more`, at most 20 names and `+K more names`;
- a not-supported line from the support check or the remove step;
- `no import changes` when nothing else applies.
After the sections, an applied call SHALL add the errors block of the edit tools (see `edit-diagnostics`), with all errors and warnings left in the checked files, not only new ones: `no errors left in the N checked file(s)`, or `errors left: <counts>` and at most 5 lines `<E|W> <path>:<line>:<column>  <code> <message>`, errors first, then `+K more (lsp_diagnostics lists them)`. A dry run SHALL have no errors block.
Names SHALL be in source order. Notes SHALL come last. Golden tests SHALL lock the format.

#### Scenario: Applied
- **WHEN** one file gets `Data` and `PropOptions` added and `toRaw` has three candidates
- **THEN** the output is
  ```
  Fixed imports in 1 file (applied)
  src/validation.ts
    added: Data (./component), PropOptions (./componentProps)
    several candidates, not added (write the import you want):
      toRaw (line 32): @vue/reactivity, @vue/runtime-dom, ../../reactivity/src/reactive
  errors left: 1 error
  E src/validation.ts:32:5  TS2304 Cannot find name 'toRaw'.
  ```

#### Scenario: Nothing to do
- **WHEN** a named file has no missing and no unused import
- **THEN** its section says `no import changes`, and the file is not written
