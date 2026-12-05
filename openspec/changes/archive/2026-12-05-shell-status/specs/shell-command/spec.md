## ADDED Requirements

### Requirement: Status command
`groot status` SHALL print which language servers groot finds for the workspace root of the call and where each comes from (see server-status "Found language servers" and "One-shot header"). It SHALL take no argument and no flag, SHALL start no language server, and SHALL exit 0. `groot --help` SHALL list it with its own line; the instructions block SHALL NOT.

#### Scenario: Status in a project
- **WHEN** `groot status` runs in a folder with a `node_modules/typescript` of version 7
- **THEN** stdout is the one-shot header, `language servers for <root> (found, not started):`, the `TypeScript` line and one line per engine, and no server process was started

#### Scenario: Same text over MCP
- **WHEN** the `groot` tool gets `status` and the `groot_status` tool is called in the same server
- **THEN** both texts show the same found block

## MODIFIED Requirements

### Requirement: Every command over both transports
Every command of this spec, the ones added before this change included (`at`, `grep`, `status`, several names in `def`), SHALL run through the MCP `groot` tool with the same words and the same text as in a shell, except that a process that stays alive also shows its session in `status` (see server-status). No command SHALL exist in one transport only. `groot_status` stays as an MCP tool with no argument; it prints the text of `groot status` for the client's root.

#### Scenario: Text search over MCP
- **WHEN** the `groot` tool gets `grep -F 'p.replace(/' src`
- **THEN** the text is the stdout of `groot grep -F 'p.replace(/' src`

#### Scenario: Symbol around a line over MCP
- **WHEN** the `groot` tool gets `at src/store.ts:19 --no-body`
- **THEN** the text is the stdout of `groot at src/store.ts:19 --no-body`
