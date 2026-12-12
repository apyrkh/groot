## MODIFIED Requirements

### Requirement: Block shape
NOTE FOR THE BUILDER (task 1.1): copy the full requirement from `openspec/specs/agent-guide/spec.md` and change: the swap of a hand-made definition names both forms of the habit, `` `rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) → `groot def X` ``; the sentence "There SHALL be no swap of a `sed -n` range read" becomes "There SHALL be no swap of a `sed -n` range read alone: reading exact lines is the wanted way; only the search-then-read pair for one symbol is swapped"; the `outline` command line says that entries have line ranges. Keep the rest.

#### Scenario: The two-step habit
- **WHEN** `groot instructions` runs
- **THEN** one swap line names `rg -n X a.ts` followed by a `sed -n` read and gives `groot def X`
