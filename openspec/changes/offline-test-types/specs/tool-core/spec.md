# Spec Delta

## MODIFIED Requirements

### Requirement: Repeat after an engine switch
When the engine of a server that a call uses is switched during the call (see ts-provider "Engine choice"), the core SHALL run the operation once more on the new engine and return only that answer, also when the first run gave one. A run whose engine was switched SHALL NOT start its write: its edits may be of two engines. The core SHALL NOT repeat when the write of files has started: then the first result stands. A repeat SHALL start from a clean state: folders that the first run made are removed. No text SHALL tell the user to run the command again because of a switch.

#### Scenario: Repo that mixes TypeScript 6 and 7 configs
- **WHEN** one package has a config with an option that TypeScript 7 removed, the others are modern, and `groot refs`, `def`, `brief` or `rename` of a symbol used in all of them runs
- **THEN** the first call gives the complete answer from `typescript-language-server`

#### Scenario: Switch before the write
- **WHEN** the switch comes after a real rename started and before it writes
- **THEN** nothing of the first run is written, and the second run writes all places

#### Scenario: Switch during the write
- **WHEN** the switch comes after a rename started to write
- **THEN** the files are written once, and the answer is that of the first run
