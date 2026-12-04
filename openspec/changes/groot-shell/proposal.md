## Why

D9 item 3. Spike S16 showed that agents call `groot` as a shell command by their own choice (6 of 6 runs, a subagent too), while the MCP tools got 0 calls in S13 and in the dogfood scan. Real sessions show the habits it replaces: agents `cat` whole code files (16-25% of all tool output), `rg` one symbol name (12-16% of searches), and rename with `sed -i` over several files. The spike is a prototype with known weak points; this item makes it a product.

The user of the command is a coding agent in a shell, often a subagent. It knows a symbol name, rarely the file, never the column. It reads `--help` at most once. Every extra call is a turn, so the first call must succeed more often, and it must never guess on a write.

## What Changes

- The `groot` bin becomes a supported product, next to `groot-mcp`, on the same core and the same pure formatters. Commands: `refs`, `def`, `outline`, `symbols`, `rename` (from the spike), plus `mv` (move a file, imports updated, same safety as `lsp_move_file`) and `instructions` (prints the agent block). `--help`, `-h`, `--version`.
- Names with several matches are ranked (exported real code first, then other real code, then tests) and the list is cut to 5 lines with one count line. The rule per command:
  - `refs`, `def` (reads): when exactly one match is in the best non-test tier, run it, and say in the first line what was picked and how to get the others. Else list ready commands, exit 2.
  - `rename`, `mv` (writes): never pick. Several matches always list ready commands, exit 2.
  - `outline`, `symbols`: no name resolution.
- The weak points from the PR #74 review are fixed:
  - any argument that starts with `-` is a flag; unknown flags fail (today `-n` is read as a name);
  - an error is exactly one line on stderr (today `outline` on a missing file prints two);
  - a file given without a line no longer falls back to the first text match: groot uses a declaration in that file, or the first match that the language server resolves to a symbol (a match in a comment never resolves).
- `refs` takes `--offset` and `--limit`, so the paging hint in the answer (`offset=20`) works as a flag.
- Exit codes: 0 ok (also after a pick), 1 error, 2 several matches.
- Installation: `npm i -g groot-mcp` (or `bun add -g groot-mcp`) puts `groot-mcp` and `groot` on PATH. The README says so, and says what `npx` and `bunx` cost per call.
- The shell instructions block has one source in the code, ships as `skills/groot/shell-instructions.md`, is printed by `groot instructions`, and is copied in the README. A test keeps the copies in sync; a budget test keeps it at or under 150 tokens.
- A speed check: cold latency of every command on a large private TS repo, numbers only.

Not in this item: `groot map`, `groot check`, reading helpers (several names in one call, "function at this line"), a daemon or a socket to the MCP server, any change to the MCP tools or their output, Python and Java work (the command may work for them through the shared core; no tests or promises).

## Capabilities

### New Capabilities

- `shell-command`: the `groot` shell command: commands, name resolution and ranking, flags, output and exit codes, installation, the shell instructions block.

### Modified Capabilities

None. The MCP tools, their schemas and their output do not change. Shared code may move (for example the workspace symbol search returns entries before formatting), and the existing golden tests prove that MCP output stays the same.

## Impact

- Code: `src/shell/`, `src/groot.ts`, a small ranking hook in the TS provider, the workspace symbol search split into "collect" and "format", `src/guide.ts` (the block), `scripts/gen-skill.ts`.
- Tests: shell tests with golden files on a new small fixture; block sync and budget tests.
- Docs: README (install and block), `docs/project-context.md` (speed check numbers, plain JS result).
- Package: one more file in `skills/groot/`. The `groot` bin is already in `package.json` from the spike.

## Findings while planning

- **Bin name.** No popular npm binary is called `groot`. The npm package `groot` (2015, about 14 downloads a week) and `groot-cli` (about 5 a week) have no `bin` at all. Homebrew has no `groot` formula. Keep the name.
- **`npx` and `bunx` per call** (warm cache, macOS arm64, start and exit of the 0.6.0 package): `node dist/cli.js` 0.08 s, `npx -y groot-mcp@0.6.0` 0.36-0.40 s, `bunx groot-mcp@0.6.0` 0.08-0.09 s. A cold first call took 3.1 s (`npx`) and 0.6 s (`bunx`). So `npx` adds about 0.3 s per call and a long command line; a global install is the main path.
- **Plain JavaScript.** With a `jsconfig.json`, name lookup, refs and rename work. With no `tsconfig.json` and no `jsconfig.json`, the server sees only the files groot opened: `groot refs <name>` says "no symbol named" for a function in a file nothing opened, and refs and rename missed a plain `import { x }` in a source file (rename listed the missed lines as text mentions, so it was not silent, but the code was left broken). This is a core gap: the MCP tools have it too. See open question 2.

## Open questions for the user

1. **Pick for reads.** Should `refs` and `def` go ahead when exactly one match is in the best non-test tier (for example `HonoRequest`: an exported class and a local type in another file), with the pick and the others in the first line? Recommended: yes. A wrong pick costs one call, the same as the list costs every time; on the S16 names it saves the second call for 2 of 5 names (`HonoRequest`, `parseBody`), while `mergePath` and `Context` still list.
2. **Plain JS with no config.** Fix the core gap as a separate small fix (`fix-plain-js-scope`: treat every file of a config-less JS root as isolated, so the dependents step opens the files that use the name), before the release that ships `groot`? Recommended: yes, a separate fix on its own branch, not in this change, because it changes MCP behavior too.
3. **README order.** The README leads with the MCP server today. Recommended: add a short "Shell command" section right after "Quick start", and keep MCP first until the dogfood rescan decides.
