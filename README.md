# groot

```text
  ▄▀▀▄
 ▐█▀▀█▌  @apyrkh/groot
  ▀▟▙▀   I am Groot.
```

Code navigation for coding agents on JS/TS: a shell command backed by a real language server. One command line in, short plain text out. Smaller and more exact than `rg` + `cat`. TypeScript and JavaScript only for now (CSS, HTML and JSON: structure only).

Before 0.10.0 this package was named `groot-mcp`.

## What an agent gets

Who uses a function, with its signature and doc line, in one call. Text mentions in files that no server reads (here a `.vue` file) are counted, not hidden:

```text
$ groot brief cartTotal
cartTotal — function, src/cart.ts:4:17
  function cartTotal(items: CartItem[]): number
  Sum of price times quantity, in cents.
4 refs in 2 files · callers: src/CartView.tsx:12 CartView, src/checkout.ts:3 checkout
(also 1 text mention in src/App.vue, not checked)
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

A global install puts `groot` on your PATH:

```sh
npm i -g @apyrkh/groot   # or: bun add -g @apyrkh/groot
groot --version
```

Without an install: `npx -y @apyrkh/groot def <name>` or `bunx @apyrkh/groot def <name>`.

## Teach your agent

An agent uses groot only when it knows about it. `groot instructions` prints the block below. Put it where your agent and its subagents read instructions (for example `CLAUDE.md` or `AGENTS.md`):

```sh
groot instructions >> AGENTS.md
```

The same text ships in the package as `skills/groot/shell-instructions.md`. The block:

````md
## Code navigation: `groot` (on PATH)
`groot`: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). It finds the place in code and gives exact line ranges, in subagents too. It replaces these guesses:
- `cat a.ts` to find one function → `groot outline a.ts`, then read the lines it names
- `rg -n X a.ts`, then `sed -n` around the hit (or `rg -n X -A20 a.ts`) → `groot def X`
- `rg "^export" a.ts` → `groot outline a.ts --exports` (several files: `src/*.ts`)
- `rg "it\(|test\(" a.test.ts` → `groot outline a.test.ts`
- `rg X src` for the uses of a symbol → `groot refs X`
Every answer has line ranges: read exactly those lines (`sed -n 40,80p a.ts`), not the whole file.
Before you change or delete a function, run `groot refs <name>` and `groot refs <name> --tests`: who uses it, and which tests.
Commands:
- `groot def <name> [<name> …]` - the source of a function, class or type; `--no-body`: only where; `--type`: a value's type
- `groot impl <name>` - implementations of an interface or a method
- `groot at <file>:<line>` - the function, member or test around a line (a window in a long one)
- `groot grep <pattern> [<path> …]` - text search; hits by function, with ranges
- `groot refs <name>` - every use, with its function; `--tests`: tests that use it
- `groot brief <name>` - signature, doc line, ref count and callers; `--body` adds the source
- `groot hover <name> <file>:<line>` - type and docs of a name, also a local
- `groot outline <file> …` - symbols with line ranges, export marks, test titles; `--exports`: exports only
- `groot symbols <query>` - symbols by part of the name
- `groot check <file> …` - errors and warnings after an edit, not of importers
- `groot rename <old> <new> [--dry-run]` - rename the real symbol in every file
- `groot mv <from> <to> [--dry-run]` - move a file and update every import
- Output is capped; a cut says how to read the rest: no `| head`.
- `grep` skips tests unless `--tests`.
- Several matches: one ready command per match (exit code 2); run the right one.
- Several commands fit in one shell line: `groot def A; groot refs B`.
- `groot --help` - all options
````

## How it works

- **By name.** Give a symbol name. Add a place (`<file>`, `<file>:<line>` or `<file>:<line>:<col>`) only when groot lists several matches. It never guesses: it prints one ready command per match (exit code 2 in a shell).
- **Several names.** `def`, `impl`, `refs`, `hover` and `brief` take several names in one call, for example `groot refs load save`. An argument after a name is its place when it has a `/` or ends in `:<line>`; write a file of this folder as `./a.ts`. Each name gets its own answer, in order.
- **Paths** are relative to the working directory.
- **Server lifetime.** Each call starts the language server and stops it.
- **Writes.** `rename` and `mv` write files; `--dry-run` writes nothing. A rename that would be incomplete, or change what a name means, refuses and writes nothing. One write runs at a time, and Ctrl-C never leaves half of it.
- `groot --help` lists every command, flag and exit code. `groot status` shows the language servers groot found.

## Supported files

- **TypeScript and JavaScript, with TSX and JSX:** every command, by a language server. The default is `tsgo` (TypeScript 7: the project's, else the bundled one); `typescript-language-server` is the other engine and the fallback.
- **CSS, HTML and JSON:** `outline`, `at` and `grep`, with the enclosing rule, element or key path, by a bundled tree-sitter parser.
- **CSS Modules (optional):** with `cssmodules-language-server` in the project (`npm i -D cssmodules-language-server`), `def` and `hover` at a place also ask it, so `styles.card` leads to its CSS rule. When more than one server answers, each answer is labelled, for example `[typescript]` and `[cssmodules]`.

groot runs the language server from your project's `node_modules`. That is as trusted as running your project.

## Configuration

- `GROOT_LOG`: `error`, `info` or `debug`. Logs go to stderr only. Logs are off unless it is set.
- `GROOT_TS_ENGINE`: `tsgo` (default), `ts-ls` or `vtsls` (install vtsls yourself). On a project below TypeScript 7, `check` uses `ts-ls` with the project's TypeScript.
- `GROOT_TS_SERVER_PATH`: the binary of the TypeScript engine.
- `GROOT_EXTRA_SERVERS=off`: never start an extra server (CSS Modules).

## Docs

- [docs/BENCHMARKS.md](docs/BENCHMARKS.md): tokens, latency and limits, measured.
- [docs/smoke-test.md](docs/smoke-test.md): a manual test on a real project.
- [docs/project-context.md](docs/project-context.md): decisions and plans.
- [CHANGELOG.md](CHANGELOG.md): release notes.
- [CLAUDE.md](CLAUDE.md): agent rules for developing groot (run `/dev` in Claude Code).

## License

[MIT](LICENSE)
