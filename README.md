```text
  ▄▀▀▄
 ▐█▀▀█▌  groot-mcp
  ▀▟▙▀   I am Groot.
```

A zero-config LSP-over-MCP server that gives coding agents compiler-grade navigation and safe renames at a fraction of the token cost.

## Quick start

Claude Code:

```sh
claude mcp add groot -- npx -y groot-mcp
```

Any MCP client:

```json
{ "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
```

Works on TypeScript, JavaScript and Python projects. Needs Node 22+ or Bun (`"command": "bunx", "args": ["groot-mcp"]`). groot uses the client's workspace root, or the current directory.

## Why groot

- **Up to 40x fewer tokens on renames.** One rename across 13 files in a real repo, compared with Read + Edit. 6x fewer over a 26-task benchmark that includes the tool schemas, and 1.8x on the first 11 tasks (1.27x like for like), which are small and favour `rg` ([details](docs/BENCHMARKS.md#tokens)).
- **No grep false positives.** Follows barrel re-exports (`export *`) and TS path aliases. Skips shadowed locals and string literals with the same name.
- **Fast.** Warm calls take under 35 ms (p50). A cold start takes about 1.5 s, and up to 8 s on a big monorepo.
- **Easy to call, any client.** Agents pass `file + line + symbol`, with no exact columns. Works in Claude Code, Codex CLI, Gemini CLI and Cursor.

## Teach your agent

groot sends a short routing guide (about 235 tokens) to every MCP client as server `instructions`. In Claude Code you can also install it as a skill:

```sh
mkdir -p .claude/skills/groot
cp node_modules/groot-mcp/skills/groot/SKILL.md .claude/skills/groot/SKILL.md
```

Without a local install, copy [skills/groot/SKILL.md](skills/groot/SKILL.md) from this repo. Other clients can read the `groot_guide` prompt or the `groot://guide` resource.

## Tools

| Tool | What it returns |
|---|---|
| `lsp_definition` | Where a symbol is declared, plus its signature line. `kind`: `definition` (default), `type` or `implementation` |
| `lsp_references` | All uses, grouped by file, paged (`limit`, `offset`, `snippets`) |
| `lsp_hover` | The type and short docs |
| `lsp_diagnostics` | Errors and warnings for up to 20 files |
| `outline` | The symbols of one file with line numbers (`depth`), instead of a Read |
| `lsp_workspace_symbol` | Find symbols by name across the workspace when you have no file yet (`query`, `limit`) |
| `symbol_brief` | One call for a symbol: signature, first doc line, ref count and top callers, instead of definition + hover + references |
| `lsp_rename` | A workspace-wide rename, written to disk (`dryRun: true` to preview) |
| `groot_status` | Running language servers: root, readiness, memory, open files |

Example output:

```text
add → src/math.ts:1:17
  export function add(a: number, b: number): number {
```

Tip: `lsp_references` shows source lines for 10 refs or fewer, and a compact list of positions for more. Pass `snippets: true` to always get source lines, or `false` to always get positions.

## Benchmark

groot output against a scripted `grep + read` baseline, tokens per task (`bun bench/tokens.ts`; gpt-tokenizer o200k_base, a proxy). Ratio = baseline / groot.

| Task | Repo | groot | Baseline | Ratio |
|---|---|---|---|---|
| definition from a call site | hono | 43 | 211 | 4.9x |
| type of an imported function | hono | 43 | 682 | 15.9x |
| all references of a class (69 refs) | hono | 637 | 2052 | 3.2x |
| rename across 3 packages | monorepo | 109 | 487 | 4.5x |
| outline of a 564-line file vs Read | hono | 313 | 6238 | 19.9x |
| `symbol_brief` vs definition + hover + references | hono | 137 | 386 | 2.8x |
| rename across 3 files | Python | 83 | 457 | 5.5x |
| find a class by name vs one `rg` | hono | 87 | 45 | 0.5x |
| diagnostics after an edit | small project | 61 | 34 | 0.6x |

Totals: 26 tasks, 8138 tokens with groot (including the 1116-token tool schema, paid once per session) against 49155 (6.0x fewer). Counted like for like with source lines on in long reference lists, 11852 (4.1x). Tasks 1-11 alone: 1.8x, and 1.27x like for like (most of those tasks are small). groot loses or ties when `rg` or `tsc` already gives a short answer in a small project. It targets medium and large repos. Method, caveats and all 26 tasks: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Configuration & limits

- `GROOT_LOG`: `error` | `info` (default) | `debug`. Logs go to stderr only.
- `GROOT_TS_ENGINE`: `ts-ls`, `vtsls` (install it yourself) or `tsgo`. Unset: `tsgo` on TS 7 workspaces, else `ts-ls`. `GROOT_TS_SERVER_PATH` sets the server binary.
- `tsgo`: a workspace with `typescript@>=7` gets the native TS 7 server (`tsc --lsp --stdio`) from its own `node_modules`, and falls back to `ts-ls` if it cannot start. `GROOT_TS_ENGINE=tsgo` opts in for other workspaces (needs a TS 7 `tsc` on `PATH`).
- Python: install a server in the project, groot does not bundle one. It looks in `.venv/bin`, `venv/bin`, `node_modules/.bin`, then `PATH`, for `basedpyright` first and `pyright` second. If it finds none, the error tells you how to install it:

  ```sh
  python -m venv .venv && .venv/bin/pip install basedpyright   # or: npm i -D basedpyright
  ```

  `GROOT_PY_ENGINE` (`basedpyright` or `pyright`) picks one, and `GROOT_PY_SERVER_PATH` sets the `*-langserver` binary. With `pyright`, `lsp_definition` with `kind: implementation` is not available. The project's venv (`.venv` or `venv`) is used to resolve installed packages. Files go to the language of their extension, so a repo with both TypeScript and Python files works; there is no setting for it.
- TypeScript, JavaScript and Python (`.py`, `.pyi`). Windows is not tested.
- Rename writes nothing if a file changed since groot read it. It refuses file renames and edits outside the workspace or in `node_modules`.
- groot runs the language server from your project's `node_modules`. That is as trusted as running your project.

The full list of limits: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Develop

Run `/dev` in Claude Code. Plans live in [docs/project-context.md](docs/project-context.md), and agent rules in [CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE)
