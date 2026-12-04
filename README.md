```text
  ▄▀▀▄
 ▐█▀▀█▌  groot-mcp
  ▀▟▙▀   I am Groot.
```

A zero-config LSP-over-MCP server that gives coding agents compiler-grade navigation and safe refactors.

## Quick start

Claude Code:

```sh
claude mcp add groot -- npx -y groot-mcp
```

Any MCP client:

```json
{ "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
```

Built for TypeScript and JavaScript. Python and Java still work, but are frozen at their 0.6 level, with no new features. Needs Node 22+ or Bun (`"command": "bunx", "args": ["groot-mcp"]`). groot uses the client's workspace root, or the current directory.

## Shell command

The package also has a `groot` command for agents that work in a shell. It takes a symbol name, with no file and no column, and prints the same short text as the MCP tools. A global install puts `groot-mcp` and `groot` on your PATH:

```sh
npm i -g groot-mcp   # or: bun add -g groot-mcp
groot refs mergePath
groot rename mergePath joinPaths --dry-run
```

Without an install, use `npx -y -p groot-mcp groot …` (about 0.3 s more per call) or `bunx -p groot-mcp groot …` (about 0.01 s more when cached). Each call starts the language server and stops it. When a name has several matches, `groot` prints one ready command per match and exits with code 2; it never picks one. `groot grep <pattern>` is a text search that shows each hit under its enclosing function, with that function's line range. Run `groot --help` for all commands.

On 5 hono symbols, `groot refs` and `groot def` printed about 7-8 times fewer tokens than `rg -n` and `cat` of the file ([details](docs/project-context.md#spike-s16-result-2026-12-04-agents-call-groot-as-a-shell-command-on-their-own-no-daemon-needed)).

Paste this block into your `CLAUDE.md` or `AGENTS.md`, or append it with `groot instructions >> AGENTS.md`:

````md
## Code navigation: `groot` (on PATH)
`groot`: TypeScript and JavaScript code navigation by a real language server. Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.
- `groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)
- `groot def <name> --no-body` - only where it is defined
- `groot def <name> <name> …` - several definitions in one call
- `groot at <file>:<line>` - the function or class member around a line, after an `rg` hit or a stack trace (instead of `sed -n`)
- `groot grep <pattern> [path]` - text search; every hit shown under its enclosing function with the line range (instead of `rg -n` + `sed -n`)
- `groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)
- `groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places
- `groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only
- `groot symbols <query>` - find symbols by a part of the name
- `groot rename <old> <new> --dry-run` - preview a rename in every file
- `groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)
- `groot mv <from> <to> --dry-run` - preview a file move
- `groot mv <from> <to>` - move a file and update every import (instead of `git mv`)
- Several matches: groot prints one ready command per match and exits with code 2; run the right one.
- `groot --help` - all options
````

## Why groot

- **Safe refactors.** `lsp_rename` edits only the real symbol, not other symbols with the same name or strings, and lists the text mentions it left (comments, test titles). References follow barrel re-exports (`export *`) across packages. On renames and multi-site callers, agents with groot used fewer tokens and turns in an A/B test ([details](docs/BENCHMARKS.md#rerun-with-instructions-2026-12-02)):
  - click rename: $0.14 to $0.09, tokens -36%.
  - tse rename: 7 to 4 turns.
  - hono callers: tokens -29%, correct 5/5 against 3/5 without groot.
- **Smaller tool output.** Tool output is 5.3x smaller than `grep + read` over 26 tasks, tool schemas included. This is tool output only, not whole agent tasks ([details](docs/BENCHMARKS.md#tokens)).
- **Fast.** Warm calls take under 35 ms (p50). The first TypeScript call takes about 0.1 s on hono (default tsgo engine). Other languages start slower. On a workspace below TypeScript 7, the first `lsp_diagnostics` starts a second server (about 1.2 s) ([details](docs/BENCHMARKS.md#latency)).
- **Easy to call, any client.** Agents pass `file + line + symbol`, with no exact columns. Works in Claude Code, Codex CLI, Gemini CLI and Cursor.

Codex CLI: `codex exec` runs with the approval policy `never`, so every groot call fails until you approve the server's tools:

```sh
codex exec -c 'mcp_servers.groot.default_tools_approval_mode="approve"' "…"
```

Or set `default_tools_approval_mode = "approve"` under `[mcp_servers.groot]` in `~/.codex/config.toml`.

## Teach your agent

Claude Code 2.1.285 or later loads `lsp_rename` and `lsp_references` without `ToolSearch`. From 2.1.287, set `"alwaysLoad": false` in the server config to turn this off.

groot sends a short routing guide (about 290 tokens on a TypeScript repo) to every MCP client as server `instructions`. In Claude Code you can also install it as a skill:

```sh
mkdir -p .claude/skills/groot
cp node_modules/groot-mcp/skills/groot/SKILL.md .claude/skills/groot/SKILL.md
```

Without a local install, copy [skills/groot/SKILL.md](skills/groot/SKILL.md) from this repo. Other clients can read the `groot_guide` prompt or the `groot://guide` resource.

Agents follow their own instruction file most. Paste this block into your `CLAUDE.md` or `AGENTS.md`, or append the shipped file:

```sh
cat node_modules/groot-mcp/skills/groot/agent-instructions.md >> CLAUDE.md
```

````md
## Code navigation (groot MCP)

When groot tools are present, use them on code instead of text search:
- `lsp_references`: who calls X, where X is used. Every use and its enclosing function in one call.
- `lsp_rename`: rename a symbol. Edits only the real symbol, lists text mentions left.
- `lsp_move_file`: move or rename a file. Updates every import, lists text mentions left.
- `lsp_definition` with `body: true`: read one function or class.
- `outline`: what a large file holds.
- `lsp_diagnostics`: after edits, on changed files.
````

## Tools

10 tools:

| Tool | What it returns |
|---|---|
| `lsp_definition` | Where a symbol is declared, plus its signature line, or its source with `body: true` (up to 60 lines, then the lines to Read). `kind`: `definition` (default), `type` or `implementation` |
| `lsp_references` | All uses, grouped by file and enclosing function, paged (`limit`, default 100; `offset`; `snippets`) |
| `lsp_hover` | The type and short docs |
| `lsp_diagnostics` | Errors and warnings for up to 20 files |
| `outline` | The symbols of one file with line numbers (`depth`), instead of a Read |
| `lsp_workspace_symbol` | Find symbols by name across the workspace when you have no file yet (`query`, `limit`) |
| `symbol_brief` | One call for a symbol: signature, first doc line, ref count and top callers, instead of definition + hover + references. `body: true` adds the source |
| `lsp_rename` | A workspace-wide rename, written to disk (`dryRun: true` to preview) |
| `lsp_move_file` | Moves or renames a file and updates every import, in one call. Written to disk (`dryRun: true` to preview). TypeScript and Java; on Python only a rename in the same folder (a move to another folder is refused: basedpyright renames only the last module name) |
| `groot_status` | Running language servers: root, readiness, memory, open files |

Example output:

```text
add → src/math.ts:1:17
  export function add(a: number, b: number): number {
```

`lsp_references` shows source lines for 10 refs or fewer, and positions only for more. `snippets: true` or `false` forces one form. Each position names the function or member it is in:

```text
src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39
```

## Benchmark: tool output

groot output against a scripted `grep + read` baseline, tokens per task (`bun bench/tokens.ts`; gpt-tokenizer o200k_base, a proxy). Ratio = baseline / groot.

| Task | Repo | groot | Baseline | Ratio |
|---|---|---|---|---|
| definition from a call site | hono | 43 | 211 | 4.9x |
| type of an imported function | hono | 43 | 682 | 15.9x |
| all references of a class (69 refs) | hono | 576 | 2052 | 3.6x |
| rename across 3 packages | monorepo | 109 | 487 | 4.5x |
| outline of a 564-line file vs Read | hono | 313 | 6238 | 19.9x |
| `symbol_brief` vs definition + hover + references | hono | 139 | 435 | 3.1x |
| rename across 3 files | Python | 83 | 457 | 5.5x |
| find a class by name vs one `rg` | hono | 87 | 45 | 0.5x |
| diagnostics after an edit | small project | 61 | 34 | 0.6x |

Total over 26 tasks: 9312 tokens with groot, including the 1280-token schema of the 10 tools, paid once per session, against 49519 (5.3x smaller). Method, whole-task results and limits: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Configuration & limits

- `GROOT_LOG`: `error` | `info` (default) | `debug`. Logs go to stderr only.
- `GROOT_TS_ENGINE`: `tsgo`, `ts-ls` or `vtsls` (install it yourself). Default: `tsgo` (the native TS 7 server: the workspace's TypeScript 7, else the bundled one), falling back to `ts-ls`. On a workspace below TypeScript 7, `lsp_diagnostics` comes from `ts-ls` with the workspace TypeScript (a second server, started on the first diagnostics call), so it sees only the errors the project's own `tsc` reports; a `tsconfig.json` with an option TypeScript 7 removed (for example `baseUrl`) gets `ts-ls` for everything. `GROOT_TS_ENGINE=ts-ls` is the way back. `GROOT_TS_SERVER_PATH` sets the server binary.
- Python: groot does not bundle a server. Install `basedpyright` (preferred) or `pyright` in the project:

  ```sh
  python -m venv .venv && .venv/bin/pip install basedpyright   # or: npm i -D basedpyright
  ```

  groot looks in `.venv/bin`, `venv/bin`, `node_modules/.bin`, then `PATH`. `GROOT_PY_ENGINE` picks the server and `GROOT_PY_SERVER_PATH` sets its binary. `pyright` has no `kind: implementation`.
- Java: groot does not bundle a server. Install jdtls (`brew install jdtls`, or a release from download.eclipse.org/jdtls); it needs a JDK 25+ (older jdtls releases run on 21) and `python3`. groot looks at `GROOT_JDTLS_PATH`, then `PATH`. `GROOT_JAVA_HOME` sets the JDK that runs jdtls (else `JAVA_HOME`). Open the repo at its build root (the folder with the root `pom.xml` or `settings.gradle`), so all modules are imported.
  - The first call starts the Maven or Gradle import, which can take minutes. Until it ends, calls answer "importing … repeat this call in 30 s" and `groot_status` shows `importing`. After 5 minutes calls go on and say the results may be incomplete.
  - jdtls has no file watcher: groot tells it about disk changes before a call (at most once in 2 s). A file written just before a call may show up only in the next call.
  - jdtls keeps its workspace in the user cache (`~/Library/Caches/groot-mcp/jdtls/` on macOS, else `$XDG_CACHE_HOME` or `~/.cache`), 250-400 MB per repo; a kept folder makes the next start fast. The import writes build output (`target/`, `build/`, `bin/`, `.gradle/`) into the repo; Gradle builds also start a Gradle daemon that stays after groot stops (`./gradlew --stop`).
- Servers: one per repo root and language; a server stops after 10 minutes without a call, and the next call starts it again. When a new server starts, groot stops the least recently used servers that have been idle for 2+ minutes while there are more than `GROOT_MAX_SERVERS` (default 8) or the servers use more memory than `GROOT_MEMORY_MB` (default: a quarter of the machine's memory). `0` turns a limit off. The limits are soft: a call is never refused, and a busy or importing server is never stopped. On Windows only the server count is checked. `groot_status` lists the last stopped servers and why.
- `outline` does not wait for the project to load, so it answers at once on a new file (except while a Java import runs).
- Languages: TypeScript, JavaScript, Python and Java. Mixed repos work: each file goes to the language of its extension. Windows is not tested.
- Rename writes nothing if a file changed since groot read it. It refuses file operations (except the file rename of a Java class rename) and edits outside the workspace or in `node_modules`.
- groot runs the language server from your project's `node_modules`. That is as trusted as running your project.

The full list of limits: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Develop

Run `/dev` in Claude Code. Plans live in [docs/project-context.md](docs/project-context.md), and agent rules in [CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE)
