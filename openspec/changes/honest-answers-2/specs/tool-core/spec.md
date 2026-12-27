# Spec Delta

## ADDED Requirements

### Requirement: Repeat after an engine switch
When the engine of a server that a call uses is switched during the call (see ts-provider "Engine choice"), the core SHALL run the operation once more on the new engine and return only that answer, also when the first run gave one. It SHALL NOT repeat when the write of files has started: then the first result stands. A repeat SHALL start from a clean state: folders that the first run made are removed. No text SHALL tell the user to run the command again because of a switch.

#### Scenario: Repo that mixes TypeScript 6 and 7 configs
- **WHEN** one package has a config with an option that TypeScript 7 removed, the others are modern, and `groot refs`, `def`, `brief` or `rename` of a symbol used in all of them runs
- **THEN** the first call gives the complete answer from `typescript-language-server`

#### Scenario: Switch during the write
- **WHEN** the switch comes after a rename started to write
- **THEN** the files are written once, and the answer is that of the first run

### Requirement: Text of a file
Every text that the core reads from disk SHALL be decoded by its byte order mark: UTF-16 (both byte orders) or UTF-8, and UTF-8 without a mark. A file that is not UTF-8 SHALL still be refused for a write.

#### Scenario: Uses in a UTF-16 file
- **WHEN** a UTF-16 source file with a byte order mark imports and uses `widget`
- **THEN** `groot refs widget` lists both uses with their source lines, and `groot rename widget w` writes nothing and names the file
