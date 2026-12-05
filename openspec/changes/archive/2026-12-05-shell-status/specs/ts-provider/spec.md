## ADDED Requirements

### Requirement: Locate the engines without starting them
Each TypeScript engine (`tsgo`, `typescript-language-server`, `vtsls`) SHALL tell where its binary is for a root without starting it, with the same lookup order as the start: override variable, the root's `node_modules`, `PATH`, then the bundled package. The answer is found (source, file, and the TypeScript version where cheap) or not found (the places checked, and the command to get it unless an override caused the miss). It SHALL NOT throw. The provider SHALL list its environment settings (`GROOT_TS_ENGINE`, `GROOT_TS_SERVER_PATH`) when they are set.

#### Scenario: Same lookup as the start
- **WHEN** an engine is found by `locate` and then started
- **THEN** the file `locate` names is the file that starts

#### Scenario: Bundled script
- **WHEN** an engine is only bundled and runs as a script under groot's runtime
- **THEN** the path is the script, not the runtime
