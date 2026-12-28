# Spec Delta

## ADDED Requirements

### Requirement: Imports in a build folder with source
`mv` SHALL follow the rule of rename "Source in a build folder is edited" for the files whose imports it updates and for the file it moves. A target path under a build folder SHALL still be refused.

#### Scenario: Importer in a source folder named build
- **WHEN** `src/build/plan.ts` counts as source and imports `../base`, and `src/base.ts` moves to `src/lib/base.ts`
- **THEN** the import becomes `../lib/base`

### Requirement: Importers that do not name the file
`mv` SHALL load the projects whose files name the moved module in any way of read-tools "Uses of a default export": by its package name or a subpath of `exports`, by a `paths` key of a tsconfig, or by its folder for an index file. A project that is found and cannot be loaded SHALL refuse the move, as one that names the file does.

#### Scenario: Import by a paths key
- **WHEN** a tsconfig maps `@org/kit` to `libs/ui/src/index.ts`, an app that is not loaded imports `@org/kit`, and `groot mv` renames that file
- **THEN** the import in the app is updated, on both engines

#### Scenario: Import by package name
- **WHEN** `exports` of `@m/a` maps `./kit` to `./src/button.ts`, another package imports `@m/a/kit`, and `groot mv` renames `button.ts`
- **THEN** that import is updated, on both engines

### Requirement: Lines of config files that name the file
`mv` SHALL list, first in `text mentions not updated`, each line that names the moved file and that the edit does not change: in the `package.json` of a folder above it, and in every `tsconfig*.json` and `jsconfig*.json` of a project folder. A line names it when a string in it, from the folder of the config or from its `baseUrl`, is the path of the file, with or without its extension. groot SHALL NOT edit these lines.

#### Scenario: Entry of a package
- **WHEN** `packages/a/package.json` has `"main": "./src/cli.ts"` on line 3, a tsconfig maps `@a` to that file in `paths`, and `groot mv` renames `cli.ts`
- **THEN** both lines are in the list, applied or with `--dry-run`, and both files are unchanged
