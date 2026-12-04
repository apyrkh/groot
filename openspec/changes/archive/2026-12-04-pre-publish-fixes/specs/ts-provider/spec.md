## MODIFIED Requirements

### Requirement: Workspace symbol search
The ts-ls and vtsls engines SHALL set `workspaceSymbolPerProject`, because tsserver searches only loaded projects. The tsgo engine SHALL NOT; it SHALL set `workspaceSymbolQueryProjects`, because tsgo searches only its loaded projects (those of open files and those a root config references) and does not say which ones these are. The ts-ls engine SHALL answer a workspace search itself with `navto` of tsserver for all loaded projects (`workspace/executeCommand` `typescript.tsserverRequest`, no file), mapped to `SymbolInformation` with LSP kinds, because ts-ls passes its most recently used file to `navto` and so searches only that file's projects. When that request fails, the standard `workspace/symbol` SHALL be used. The vtsls engine SHALL drop the `()` that vtsls adds to function and method names. The TS provider SHALL call tool configs (`*.config.*`), dotfiles and declaration files auxiliary, so the warm-up opens them last.

#### Scenario: Last used file does not narrow the search
- **WHEN** the files of all fixture packages are open and the last file used is in `app-a`
- **THEN** a search for a symbol of `core` finds it on ts-ls, as on tsgo

#### Scenario: tsgo
- **WHEN** the TS 7 fixture is served by tsgo and the call has no open document
- **THEN** the symbols of all packages are found

#### Scenario: tsgo, monorepo with no root config
- **WHEN** tsgo serves a monorepo whose packages each have a `tsconfig.json`, the root has none, and two packages declare `makeWidget`
- **THEN** a search for `makeWidget` lists both declarations, and `groot rename makeWidget <new>` lists both and exits 2

#### Scenario: vtsls function names
- **WHEN** vtsls answers `lookupToken()` for a function
- **THEN** the match is named `lookupToken`
