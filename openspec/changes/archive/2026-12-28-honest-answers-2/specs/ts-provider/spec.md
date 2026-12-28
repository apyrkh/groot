# Spec Delta

## ADDED Requirements

### Requirement: Source in build folders
In a git work tree, a TS or JS file that git keeps under a folder named `dist`, `build` or `coverage` SHALL be one of:
- **source**, when the nearest project config, or one it references, includes it: like any other source file, for every command.
- **output**, when it lies in the `outDir` or `declarationDir` of any `tsconfig*.json` of a project folder, also when it is included: left out with no note.
- **unknown**, otherwise: left out, and an answer about a name that it holds says so.

#### Scenario: Tracked source
- **WHEN** `src/build/plan.ts` is tracked and the tsconfig includes `src`
- **THEN** it is source

#### Scenario: Committed output
- **WHEN** `dist/base.js` and `dist/base.d.ts` are committed, and the tsconfig has `outDir: "dist"` and no `include`
- **THEN** they are output: `groot def base` prints one match and no note

#### Scenario: Script in no config
- **WHEN** `build/gen.js` is tracked and the tsconfig includes only `src`
- **THEN** it is unknown

### Requirement: Limits of the build folder rule
A config without `exclude` SHALL leave out its own `outDir` and `declarationDir`, as in TypeScript. Settings that a config takes over through a relative `extends` SHALL count, with paths of the folder they are written in; when a config or one it extends cannot be read, it SHALL count as including the file. `node_modules` and `.git` SHALL always be left out. Without git, files under `dist`, `build` and `coverage` SHALL be left out by name.

#### Scenario: Committed dependencies
- **WHEN** `node_modules` is committed
- **THEN** none of its files is source

#### Scenario: Output folder in an extended config
- **WHEN** `p/tsconfig.json` extends `../base.json`, which has `outDir: "${configDir}/dist"`, and `p/dist/a.d.ts` is committed
- **THEN** it is output
