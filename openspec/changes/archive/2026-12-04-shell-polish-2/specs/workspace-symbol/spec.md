## ADDED Requirements

### Requirement: Files that no config owns, in a root with configs
When the provider marks some source files of the root as isolated and others not (TS: a repo with a `tsconfig.json` or `jsconfig.json`, and files such as `scripts/*.ts` outside every `include`), the warm-up SHALL also open the isolated files whose text holds the query (any case), whole-word matches first, then in warm-up order, after the project opens and never past the open-file limit (the documents already open count against it). The files left closed SHALL be reported with the same line as in a root where every file is isolated (`(<N> more files hold the query but stayed closed at the open-file limit; use a longer query or rg)`) and SHALL cut the exact-name list. When no file is isolated, this step SHALL NOT run.

#### Scenario: Declaration in `scripts/`
- **WHEN** a root has a `tsconfig.json` with `include: ["index.ts"]`, and `scripts/tool.ts` (outside it) declares `buildAll`
- **THEN** `groot refs buildAll` finds the declaration, with exit code 0

#### Scenario: A second declaration in a project
- **WHEN** `index.ts` declares `buildAll` too
- **THEN** `groot rename buildAll <new>` lists both and exits 2, and nothing is written
