# ts-provider Specification

## Purpose
The TS provider maps TypeScript and JavaScript files to a TS language server and picks the engine, its binary and the TypeScript it uses, following A4 and the "project first" rule.

## Requirements

### Requirement: File mapping
The TS provider SHALL claim `.ts .tsx .mts .cts .js .jsx .mjs .cjs` and give each file the matching LSP languageId (`typescript`, `typescriptreact`, `javascript`, `javascriptreact`). All of them SHALL share one server per root.

#### Scenario: Mixed files
- **WHEN** calls name a `.ts` file and a `.jsx` file in the same root
- **THEN** both use one server, and the `.jsx` file is opened as `javascriptreact`

### Requirement: Engine choice
The default engine SHALL be `typescript-language-server`. `GROOT_TS_ENGINE=vtsls` SHALL select `vtsls`. Any other value SHALL log a one-line warning and use the default.

#### Scenario: Default
- **WHEN** `GROOT_TS_ENGINE` is unset
- **THEN** the server is `typescript-language-server --stdio`

#### Scenario: Unknown engine
- **WHEN** `GROOT_TS_ENGINE=foo`
- **THEN** a warning is logged and `typescript-language-server` is used

### Requirement: Binary resolution
The engine binary SHALL be found in this order: `GROOT_TS_SERVER_PATH`, the root's `node_modules/.bin`, `PATH`, then the bundled copy (`typescript-language-server` only). If no binary is found, the call SHALL return one error line that names the engine and the places checked.

#### Scenario: Project binary wins
- **WHEN** the root has `node_modules/.bin/typescript-language-server`
- **THEN** that binary is used, not the bundled one

#### Scenario: vtsls missing
- **WHEN** `GROOT_TS_ENGINE=vtsls` and no `vtsls` binary is found
- **THEN** the call returns an error that names `vtsls` and how to install it

### Requirement: TypeScript resolution
The provider SHALL use the root's own `typescript` when its version is below 7 and it ships `lib/tsserver.js`. Otherwise it SHALL use the bundled TypeScript 6. When the root has `typescript` 7 or later, it SHALL log one warning line. The chosen TypeScript and its source (`workspace` or `bundled`) SHALL be logged at info level.

#### Scenario: Workspace TS 6
- **WHEN** the root has `typescript@6` with `lib/tsserver.js`
- **THEN** the engine is pointed at it and the log says `workspace`

#### Scenario: Workspace TS 7
- **WHEN** the root has `typescript@7`
- **THEN** the engine is pointed at the bundled TypeScript 6 and one warning line is logged

### Requirement: Engine settings and signals
For `typescript-language-server`, the provider SHALL pass `hostInfo: "groot-mcp"` and the chosen `tsserver.path` in `initializationOptions`. For `vtsls`, it SHALL answer `workspace/configuration` with the chosen TypeScript and `autoUseWorkspaceTsdk: false`. `$/typescriptVersion` SHALL be logged when it arrives and SHALL NOT be used for readiness.

#### Scenario: Version notice
- **WHEN** `typescript-language-server` sends `$/typescriptVersion`
- **THEN** its version and source are logged at info level and readiness does not change

### Requirement: Project grouping for dependent projects
For the "open dependent projects" step, the TS provider SHALL group files by their nearest directory with a `package.json` and by kind (spec files such as `*.test.*`, `*.spec.*` or files under `test/`, `tests/`, `__tests__/`, against build files). It SHALL skip `node_modules`, `.git`, `dist`, `build` and `coverage`.

#### Scenario: Spec and build in one package
- **WHEN** a package has `src/a.ts` and `src/a.test.ts` that both use the identifier
- **THEN** they are two groups, and one file of each is opened

### Requirement: Status name and detail
Each TS engine SHALL give a display name for `groot_status`: `typescript-language-server` or `vtsls`. After it is prepared, it SHALL give a status detail `TS <version> (<source>)`, with the TypeScript it chose and where it came from: `workspace` or `bundled`. The detail SHALL come from groot's own TypeScript choice, not from `$/typescriptVersion`: groot always passes the TypeScript path, so the engine's own notice would name it as a user setting.

#### Scenario: Workspace TypeScript
- **WHEN** the workspace has `typescript` 6.0.3 with `tsserver.js`
- **THEN** the engine's status detail is `TS 6.0.3 (workspace)`

#### Scenario: Bundled fallback
- **WHEN** the workspace has `typescript` 7 or no `typescript`
- **THEN** the status detail names the bundled version with source `bundled`
