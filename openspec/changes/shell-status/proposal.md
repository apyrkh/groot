## Why

When groot says "no provider" or starts an unexpected engine, the agent and the owner cannot see which language servers groot found for the project, and from where. The MCP server has `groot_status`, which shows only the running servers. The shell has nothing: a shell call starts no session, so a status call there would be empty. D10 item 3 (Part B, step 3) asks for the answer a shell call can give: what is found, and where it came from. Items 5 and 6 (extra servers) will list more servers in the same output.

## What Changes

- New command `groot status`: for the workspace root of the call, one block per language and one line per engine, in the order groot tries them. A found engine shows its role (`serves` for the first found, `fallback` for the others), the version where it is cheap to know (the TypeScript version), where it came from (`project`, `PATH`, `bundled`, `env`) and the file. A missing engine shows the places looked at and the one-line way to get it. Environment settings that change the choice (`GROOT_TS_ENGINE`, `GROOT_TS_SERVER_PATH`) are shown after the language name.
- `status` only resolves: it starts no language server and opens no document.
- One formatter for both: the MCP tool `groot_status` prints the same block (after its running-server lines). `groot status` over the MCP `groot` tool and `groot_status` give the same facts. In a one-shot process the header has no pid and the running-server part is left out, as no session exists.
- A provider's engine gets an optional `locate()` (found or not, with the source and the path, never throws) and a provider an optional `envSettings`. TypeScript implements them for its three engines, from the lookup that `prepare()` already does (one code path). The frozen Python and Java providers do not: they are not listed.
- `groot --help` lists `status`. The instructions block (`src/guide.ts`) does not: the block is paid for in every session, and `status` is for the moment something is wrong. No instruction file changes.

Not in this change: extra servers, custom servers, a version of the engine package itself (only the TypeScript version), a probe that starts the server, anything for items 4-6.

## Capabilities

### Modified Capabilities

- `shell-command`: the `status` command; the "every command in both transports" rule.
- `server-status`: the found-engines block; a one-shot header.
- `ts-provider`: `locate` and the order of the lookup.

## Impact

- Code: `src/providers/types.ts`, `src/providers/ts/{engines,index}.ts`, `src/core/{status,tool-core}.ts`, `src/tools/{status,format/status}.ts`, `src/shell/{shell,format}.ts`.
- Output: `groot_status` gets the new block at the end; its other lines and the existing goldens do not change.
- Tests: formatter goldens, a TS engine `locate` test on a fake runtime, a shell test on a fixture, the parity test, the help golden.
