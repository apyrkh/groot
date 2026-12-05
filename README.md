```text
  ▄▀▀▄
 ▐█▀▀█▌  groot-mcp
  ▀▟▙▀   I am Groot.
```

Compiler-grade code navigation and safe refactors for coding agents. One command line, sent in a shell or over MCP.

## Quick start

In a shell, for agents that run commands. A global install puts `groot` and `groot-mcp` on your PATH:

```sh
npm i -g groot-mcp   # or: bun add -g groot-mcp
groot refs mergePath
groot rename mergePath joinPaths --dry-run
```

Without an install: `npx -y -p groot-mcp groot …` or `bunx -p groot-mcp groot …`.

Over MCP, in Claude Code:

```sh
claude mcp add groot -- npx -y groot-mcp
```

Any MCP client:

```json
{ "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
```

Built for TypeScript and JavaScript. CSS, HTML and JSON files get `outline`, `at` and `grep` context from a bundled parser (no language server). Python and Java still work, but are frozen at their 0.6 level, with no new features. Needs Node 22+ or Bun (`"command": "bunx", "args": ["groot-mcp"]`).

## One API, two ways to send it

groot has one set of commands. The `groot` command runs them in a shell. The MCP server has one tool, `groot`, that takes the same command line in `command` and returns the same text. Its second tool, `groot_status`, shows the running language servers.

```text
groot def <name> [<place>] [<name> …] [--no-body] [--type]   the source of a function, class or type
groot impl <name> [<place>]                                  the implementations of an interface or a method
groot at <file>:<line> [<file>:<line> …] [--no-body]         the function or member around a line
groot grep <pattern> [<path> …] [-F] [-i] [-w] [--tests]     text search, each hit under its function
groot refs <name> [<place>] [--snippets] [--declaration]     every use, with its enclosing function
groot hover <name> [<place>]                                 the type and the docs of a name
groot brief <name> [<place>] [--body]                        signature, doc line, ref count, callers
groot outline <file> [--depth N]                             the symbols of a file, with line numbers
groot symbols <query> [--limit N]                            find symbols by a part of the name
groot check <file> [<file> …] [--severity error|warning|all] errors and warnings of up to 20 files
groot rename <old> <new> [<place>] [--dry-run]               rename the real symbol in every file
groot mv <from> <to> [--dry-run]                             move a file and update every import
groot status                                                 the language servers found here, and from where
```

- **By name.** Give a symbol name. Add a place (`<file>`, `<file>:<line>` or `<file>:<line>:<col>`) only when groot lists several matches.
- **groot never guesses.** For several matches it prints one ready command per match (exit code 2 in a shell) and you run the right one.
- **Paths** in the arguments and in the answers are relative to the working directory (over MCP: the client's workspace root).
- **In a shell** each call starts the language server and stops it. **Over MCP** the server stays loaded between calls. The MCP tool is not a shell: no pipes, use `--limit`, `--offset` or `--depth`.
- `groot --help` lists every command and flag. It works through the MCP tool too.

Example output:

```text
$ groot def add
add → src/math.ts:1:17 (lines 1-3)
  export function add(a: number, b: number): number {
    return a + b;
  }
```

`groot refs` shows source lines for 10 refs or fewer, and positions only for more (`--snippets` or `--no-snippets` forces one form). Each position names the function or member it is in:

```text
src/hono-base.ts  31:36 · basePath 271:24 · #addRoute 406:12 409:39
```

## Numbers

Measured on the command API ([docs/BENCHMARKS.md](docs/BENCHMARKS.md)); token counts use o200k_base as a proxy.

- **Session cost over MCP:** the tool list is 194 tokens and the server instructions 638 tokens on a TypeScript repo ([details](docs/BENCHMARKS.md#session-cost)).
- **Tool output:** over 26 scripted tasks, groot printed 8807 tokens, the session cost included, against 49435 for `grep + read` (5.6x smaller). This is tool output only, not whole agent tasks ([details](docs/BENCHMARKS.md#tokens)).
- **Against the shell way:** on 5 hono symbols, `groot refs` printed 8.2x fewer tokens than `rg -n`, and `groot def` 7.9x fewer than `cat` of the file ([details](docs/BENCHMARKS.md#output-size-against-the-shell-way)).
- **Warm calls over MCP** on hono take 1-94 ms (p50) ([details](docs/BENCHMARKS.md#latency)). `groot check` in a shell is a cold type check: 0.12 s for one file on a TypeScript 7 repo, 1.7-1.9 s on a workspace below TypeScript 7, where a second server starts ([details](docs/BENCHMARKS.md#groot-check-cold)).

## Teach your agent

Over MCP, groot sends its instructions block to every client as the server `instructions`. For a shell, paste this block into your `CLAUDE.md` or `AGENTS.md`, or append it with `groot instructions >> AGENTS.md` (`groot instructions --mcp` prints the form for the MCP tool):

````md
## Code navigation: `groot` (on PATH)
`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). Use it when you know a symbol name, in subagents too: smaller and more exact than `rg` or `cat`.
- `groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)
- `groot def <name> --no-body` - only where it is defined
- `groot def <name> <name> …` - several definitions in one call
- `groot def <name> --type` - the definition of the type of a value
- `groot impl <name>` - the implementations of an interface or a method
- `groot at <file>:<line>` - the function or class member around a line, after an `rg` hit or a stack trace (instead of `sed -n`)
- `groot grep <pattern> [path]` - text search; every hit shown under its enclosing function with the line range (instead of `rg -n` + `sed -n`)
- `groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)
- `groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places
- `groot brief <name>` - signature, doc line, ref count and callers in one call; `--body` adds the source
- `groot hover <name> <file>:<line>` - the type and the docs of a name, also a local or a parameter
- `groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only
- `groot symbols <query>` - find symbols by a part of the name
- `groot check <file> …` - the errors and warnings of files, after an edit (instead of `tsc`)
- `groot rename <old> <new> --dry-run` - preview a rename in every file
- `groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)
- `groot mv <from> <to> --dry-run` - preview a file move
- `groot mv <from> <to>` - move a file and update every import (instead of `git mv`)
- Several matches: groot prints one ready command per match (exit code 2 in a shell); run the right one.
- `groot --help` - all options
````

## Writes and approval

`rename` and `mv` write files. `--dry-run` shows the edits and writes nothing. A typo in a flag is an error and never a write, and a rename that would be incomplete refuses and writes nothing.

Over MCP there is one tool for every command, so the `groot` tool is not marked read-only: a client that allows the tool also allows renames and moves.

Codex CLI: `codex exec` runs with the approval policy `never`, so every groot call fails until you approve the server's tools (this approves writes too):

```sh
codex exec -c 'mcp_servers.groot.default_tools_approval_mode="approve"' "…"
```

Or set `default_tools_approval_mode = "approve"` under `[mcp_servers.groot]` in `~/.codex/config.toml`.

## Configuration & limits

- `GROOT_LOG`: `error` | `info` (default) | `debug`. Logs go to stderr only.
- `GROOT_TS_ENGINE`: `tsgo`, `ts-ls` or `vtsls` (install it yourself). Default: `tsgo` (the native TS 7 server: the workspace's TypeScript 7, else the bundled one), falling back to `ts-ls`. On a workspace below TypeScript 7, `groot check` comes from `ts-ls` with the workspace TypeScript (a second server, started on the first check), so it sees only the errors the project's own `tsc` reports; a `tsconfig.json` with an option TypeScript 7 removed (for example `baseUrl`) gets `ts-ls` for everything. `GROOT_TS_ENGINE=ts-ls` is the way back. `GROOT_TS_SERVER_PATH` sets the server binary.
- Python: groot does not bundle a server. Install `basedpyright` (preferred) or `pyright` in the project:

  ```sh
  python -m venv .venv && .venv/bin/pip install basedpyright   # or: npm i -D basedpyright
  ```

  groot looks in `.venv/bin`, `venv/bin`, `node_modules/.bin`, then `PATH`. `GROOT_PY_ENGINE` picks the server and `GROOT_PY_SERVER_PATH` sets its binary. `pyright` has no `groot impl`.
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

## What changed since 0.6.0

- The MCP server has 2 tools: `groot` (one command line in `command`) and `groot_status`. The old tools are gone, with no alias: `lsp_definition`, `lsp_references`, `lsp_hover`, `lsp_diagnostics`, `lsp_rename`, `lsp_move_file`, `lsp_workspace_symbol`, `outline` and `symbol_brief`. Replace allow-lists and instructions that name them.
- The same calls as commands: `def` (`--type`, and `impl` for implementations), `refs`, `hover`, `check`, `rename`, `mv`, `symbols`, `outline`, `brief`.
- Symbols are addressed by name. A file and a line are needed only when groot lists several matches. `occurrence` is gone: use `<file>:<line>:<col>`.
- New commands: `at` and `grep`. The package has a second bin, `groot`.
- The `groot_guide` prompt, the `groot://guide` resource, `SKILL.md` and `agent-instructions.md` are gone. Use `groot instructions` or `groot instructions --mcp`.
- Printed paths are relative to the working directory. Hints are flags (`--offset 30`, `--depth 2`).

## Develop

Run `/dev` in Claude Code. Plans live in [docs/project-context.md](docs/project-context.md), and agent rules in [CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE)
