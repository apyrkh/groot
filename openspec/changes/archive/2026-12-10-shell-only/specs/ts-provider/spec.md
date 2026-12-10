## MODIFIED Requirements

### Requirement: Engine settings and signals
For `typescript-language-server`, the provider SHALL pass `hostInfo: "groot"` and the chosen `tsserver.path` in `initializationOptions`. For `vtsls`, it SHALL answer `workspace/configuration` with the chosen TypeScript and `autoUseWorkspaceTsdk: false`. `$/typescriptVersion` SHALL be logged when it arrives and SHALL NOT be used for readiness.

#### Scenario: Version notice
- **WHEN** `typescript-language-server` sends `$/typescriptVersion`
- **THEN** its version and source are logged at info level and readiness does not change

#### Scenario: Host name
- **WHEN** `typescript-language-server` is started
- **THEN** its `initializationOptions` hold `hostInfo: "groot"`
