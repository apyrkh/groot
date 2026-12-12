## MODIFIED Requirements

### Requirement: CSS outline
NOTE FOR THE BUILDER (task 1.1): copy the full requirement from `openspec/specs/file-structure/spec.md` and change only the group line: the outline shows one line for more than 10 custom properties, `<a>-<b>  <n> custom properties`, at the first of them (the range is the usual range of an entry, `outline` spec). In the scenario "A big theme" the line is `4-101  98 custom properties`.

#### Scenario: A big theme
- **WHEN** `@theme { … }` holds 98 custom properties on lines 4-101
- **THEN** the default outline shows `@theme` with one line `4-101  98 custom properties` under it, `--depth 3` lists the 98 under that line, and `groot at` on line 50 names the property `in @theme`
