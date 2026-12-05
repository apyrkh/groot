# groot

```text
  ▄▀▀▄
 ▐█▀▀█▌  groot-mcp
  ▀▟▙▀   I am Groot.
```

Code navigation and safe renames for coding agents on the JS/TS web stack. A real language server answers; the agent sends one command line, in a shell or over MCP, and gets short plain text back. Smaller and more exact than `rg` + `cat`.

This page describes `main`. The npm release (0.7.0) does not have the CSS, HTML and JSON support, `groot status` and the CSS Modules server yet.

## What an agent gets

Who uses a function, with its signature and doc line, in one call. Text mentions in files that no server reads (here a `.vue` file) are counted, not hidden:

```text
$ groot brief cartTotal
cartTotal — function, src/cart.ts:4:17
  function cartTotal(items: CartItem[]): number
  Sum of price times quantity, in cents.
4 refs in 2 files · callers: src/CartView.tsx:12 CartView, src/checkout.ts:3 checkout
(also 1 text mention in 1 .vue file, not checked)
```

Text search where each hit sits under its function, CSS rule or media query:

```text
$ groot grep cart-total
3 hits in 2 files
src/CartView.tsx
  function CartView (lines 5-16)
    12: {open && <p className="cart-total">{cartTotal(items)}</p>}
-- other files --
src/cart.css
  .cart .cart-total (lines 1-3)
  …
  .cart-total (lines 5-7) in @media (max-width: 600px)
  …
```

From `styles.panel` in TSX to the CSS Modules rule (needs the optional CSS Modules server):

```text
$ groot def panel src/CartView.tsx:11
panel → src/CartView.module.css:1:2 (lines 1-4)
  .panel {
    padding: 8px;
    border: 1px solid #ccc;
  }
```

## Install

Needs Node 22+ or Bun. CI runs on Linux (Node 22 and 24); macOS is used every day; Windows is not tested.

In a shell (the main way), for agents that run shell commands. A global install puts `groot` and `groot-mcp` on your PATH:

```sh
npm i -g groot-mcp   # or: bun add -g groot-mcp
groot --version
```

Without an install: `npx -y -p groot-mcp groot …` or `bunx -p groot-mcp groot …`.

Over MCP, in Claude Code:

```sh
claude mcp add groot -- npx -y groot-mcp
```

Any MCP client (with Bun: `"command": "bunx", "args": ["groot-mcp"]`):

```json
{ "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
```

The server has two tools. `groot` takes the same command line in `command` and returns the same text as the shell. `groot_status` shows the running language servers.

## Teach your agent

An agent uses groot only when it knows about it. `groot instructions` prints the block below. Put it where your agent and its subagents read instructions (for example `CLAUDE.md` or `AGENTS.md`):

```sh
groot instructions >> AGENTS.md
```

The MCP server also sends the block, in its MCP form, as its server instructions. `groot instructions --mcp` prints that form. Both texts ship in the package as `skills/groot/shell-instructions.md` and `skills/groot/mcp-instructions.md`. The shell block:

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

## How it works

- **By name.** Give a symbol name. Add a place (`<file>`, `<file>:<line>` or `<file>:<line>:<col>`) only when groot lists several matches. It never guesses: it prints one ready command per match (exit code 2 in a shell).
- **Paths** are relative to the working directory (over MCP: the client's workspace root).
- **Server lifetime.** In a shell, each call starts the language server and stops it. Over MCP, the server stays loaded between calls and stops after 10 idle minutes.
- **Writes.** `rename` and `mv` write files; `--dry-run` writes nothing. A rename that would be incomplete refuses and writes nothing.
- `groot --help` lists every command, flag and exit code. `groot status` shows the language servers groot found.

## Supported files

- **TypeScript and JavaScript, with TSX and JSX:** every command, by a language server. The default is `tsgo` (TypeScript 7: the project's, else the bundled one); `typescript-language-server` is the other engine and the fallback.
- **CSS, HTML and JSON:** `outline`, `at` and `grep`, with the enclosing rule, element or key path, by a bundled tree-sitter parser.
- **CSS Modules (optional):** with `cssmodules-language-server` in the project (`npm i -D cssmodules-language-server`), `def` and `hover` at a place also ask it, so `styles.card` leads to its CSS rule. When more than one server answers, each answer is labelled, for example `[typescript]` and `[cssmodules]`.

groot runs the language server from your project's `node_modules`. That is as trusted as running your project.

## Configuration

- `GROOT_LOG`: `error`, `info` or `debug`. Logs go to stderr only. Over MCP the default is `info`; in a shell, logs are off unless it is set.
- `GROOT_TS_ENGINE`: `tsgo` (default), `ts-ls` or `vtsls` (install vtsls yourself). On a project below TypeScript 7, `check` uses `ts-ls` with the project's TypeScript.
- `GROOT_TS_SERVER_PATH`: the binary of the TypeScript engine.
- `GROOT_EXTRA_SERVERS=off`: never start an extra server (CSS Modules).
- `GROOT_MAX_SERVERS` (default 8) and `GROOT_MEMORY_MB` (default: a quarter of the machine's memory): soft limits. When a new server starts, groot stops idle servers above them. `0` turns a limit off.

## Docs

- [docs/BENCHMARKS.md](docs/BENCHMARKS.md): tokens, latency and limits, measured.
- [docs/smoke-test.md](docs/smoke-test.md): a manual test on a real project.
- [docs/project-context.md](docs/project-context.md): decisions and plans.
- [CLAUDE.md](CLAUDE.md): agent rules for developing groot (run `/dev` in Claude Code).

## License

[MIT](LICENSE)
