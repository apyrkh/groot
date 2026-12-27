# Spec Delta

## ADDED Requirements

### Requirement: Imports in a build folder with source
`mv` SHALL follow the rule of rename "Source in a build folder is edited" for the files whose imports it updates and for the file it moves. A target path under a build folder SHALL still be refused.

#### Scenario: Importer in a source folder named build
- **WHEN** `src/build/plan.ts` counts as source and imports `../base`, and `src/base.ts` moves to `src/lib/base.ts`
- **THEN** the import becomes `../lib/base`
