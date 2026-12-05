## Context

`groot_status` (server-status) shows the process and the running servers. A shell call is a fresh process with no running server, so the same text would say nothing. What a shell call can know is what groot would start for the root: the engines, in the order it tries them, and whether each is found.

## Decisions without the user

- **Resolve, never start.** `status` finds the binaries on disk (file exists, `which`, package.json reads). Starting a server takes seconds to minutes (Java, a big TS root), can fail, and would make the command part of the problem it should explain. A start problem shows in the answer of the real command.
- **One command, one formatter.** `groot status` runs the core tool `groot_status`; the MCP `groot_status` tool is the same call. The formatter prints the header, the running servers (only in a process that stays alive), then the found engines. A one-shot process prints no pid and no running-server part: there is no session, so nothing is invented. `groot_status` keeps working for clients that want a tool with no argument (it is also the pointer in the importing notes).
- **Found block at the end.** The running-server lines stay in line 2 onward, so the existing tests and goldens of `groot_status` keep their shape. In a one-shot process the block follows the header directly.
- **Lookup code is shared.** `prepare()` and `locate()` call the same lookup (`lookupBinary`, `lookupTsgo`); `prepare()` still throws the same errors. No second copy of the order override, project `.bin`, PATH, bundled.
- **Source words.** `project` (the root's `node_modules`, or `project <folder>` for a nested package's TypeScript), `PATH`, `bundled`, `env` (an override variable). The tsgo source word of the old status detail (`workspace`, `override`) is mapped to these. Paths below the root are printed relative to it; the home directory is `~`; no machine path is stored in a test.
- **Version where cheap.** The TypeScript version: tsgo is TypeScript 7 (`TS 7.0.2`); typescript-language-server and vtsls show the TypeScript they would use, with its source (`TS 6.0.3 (bundled)`), as the running status does. The version of the language-server package is not read: it would need a package walk per bin layout, and agents act on the TypeScript version.
- **Role.** The first found engine of the list is `serves`, the others `fallback`. A start can still be refused later (for example a TS 6 config that tsgo cannot read): `status` says what is found, not what a later start decides.
- **Which languages.** Providers whose engines implement `locate`: TypeScript now. Frozen Python and Java are not listed (direction of 2026-12-04). Every language is listed with no check for source files: "found" is about the machine and the root, and a project with no TS files still shows its engines.
- **Not found.** One line: `<name>  not found · checked <places> · get it: <command>`. After a wrong override (`GROOT_TS_SERVER_PATH` points to nothing) the install hint is left out: an install does not fix it.
- **Format is a list per engine.** `<name>  <role> · <detail> · <source> · <path>` under a language line, so later servers (items 5, 6) are more lines, not new sentences. Nothing for them is built now.
- **Help only.** `status` is in `--help` and not in the instructions block. The block is loaded in every session; a status call is rare and is reached from `--help` or from the owner. No change in `src/guide.ts`, so the instruction files stay as they are.
- **Same root as the other commands.** The root is the nearest folder with `.git` from the working directory (as every command), so `groot status` shows what `groot refs` would use.

## Risks / Trade-offs

- `engines()` of a provider runs for the status call; for Python and Java it is called too (cheap, nothing starts) and their result is dropped when no engine can `locate`.
- "serves" is a forecast: tsgo may be refused at start and ts-ls take over. The text says "serves" for the first found engine only; the real engine of a running server is shown in the running-server line.
