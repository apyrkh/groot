# groot-mcp

An MCP server that gives coding agents real code navigation: go to definition, find references, hover, diagnostics and rename. It runs real language servers under the hood and keeps the answers short, so the agent spends fewer tokens.

Works with any MCP client: Claude Code, Codex CLI, Gemini CLI, Cursor and others.

**Status:** v0.1.0, ready to publish. TypeScript and JavaScript only.

## Install

Claude Code:

```sh
claude mcp add groot -- npx -y groot-mcp
```

Any MCP client (generic JSON config):

```json
{ "mcpServers": { "groot": { "command": "npx", "args": ["-y", "groot-mcp"] } } }
```

With Bun:

```json
{ "mcpServers": { "groot": { "command": "bunx", "args": ["groot-mcp"] } } }
```

Needs Node 22 or newer (or Bun). Start it in your project folder: groot uses the MCP client's workspace root, or the current directory.

To test a local build before it is on npm, pack it and run the tarball: `npm pack`, then `npx -y -p ./groot-mcp-0.1.0.tgz groot-mcp` (or `bunx --package ./groot-mcp-0.1.0.tgz groot-mcp`). `bash bench/smoke-install.sh` does this with empty caches.

## Tools

All tools take `file` (relative to the workspace root), a 1-based `line`, and a `symbol` name. Optional `column` and `occurrence` choose between several matches on a line. Output is short plain text.

- `lsp_definition`: where a symbol is declared.

  ```text
  add → src/math.ts:1:17
    export function add(a: number, b: number): number {
  ```

- `lsp_hover`: the type and docs.

  ```text
  function parseConfig(raw: string): Config
  Parses raw config text.
  ```

- `lsp_references`: all uses, grouped by file, with a `limit` (default 30) and `offset`.

  ```text
  computeTotal: 6 refs in 3 files
  packages/app-a/src/index.ts
    1:10  import { computeTotal } from "../../core/src/index";
    3:23  export const totalA = computeTotal([1, 2, 3]);
  ```

- `lsp_diagnostics`: errors for up to 20 files (`severity` default `warning`).

  ```text
  src/math.ts — 1 error
  E 2:3  TS2322 Type 'number' is not assignable to type 'string'.
  src/index.ts — clean
  ```

- `lsp_rename`: a safe workspace-wide rename, written to disk. Use `dryRun: true` to preview.

  ```text
  Renamed computeTotal → sumItems: 7 edits in 4 files (applied)
  packages/app-a/src/index.ts: 1:10, 3:23
  ```

Rename checks every file again right before writing. If a file changed meanwhile, nothing is written. A failed write is rolled back. BOM, line endings and file mode are kept.

## Settings

Only environment variables. There is no config file.

- `GROOT_LOG`: `error`, `info` (default) or `debug`. `debug` also traces JSON-RPC. Logs go to stderr.
- `GROOT_TS_ENGINE`: `ts-ls` (default, `typescript-language-server`) or `vtsls`.
- `GROOT_TS_SERVER_PATH`: path to the language server binary. Overrides the lookup (project `node_modules/.bin`, then `PATH`, then the bundled one).

groot starts the language server found in your project. That is project code, at the same trust level as running the project.

## Token benchmark

Question: how many tokens does an agent spend on one navigation task with groot, compared with `grep + read`?

| # | Task | Repo | groot | Baseline | Baseline / groot |
|---|---|---|---|---|---|
| 1 | definition (call site) | single | 42 | 95 | 2.26x |
| 2 | type / hover | single | 33 | 154 | 4.67x |
| 3 | references, cross-package | monorepo | 166 | 160 | 0.96x |
| 4 | diagnostics after an edit | single | 63 | 34 | 0.54x |
| 5 | rename across 3 packages | monorepo | 109 | 487 | 4.47x |
| 6 | definition (call site) | hono | 43 | 211 | 4.91x |
| 7 | type / hover of an imported function | hono | 43 | 682 | 15.86x |
| 8 | references, class (69 refs, 3 pages) | hono | 1547 | 2052 | 1.33x |
| 9 | references, name shared by 2 functions | hono | 665 | 1161 | 1.75x |
| 10 | diagnostics after an edit | hono | 257 | 273 | 1.06x |

Total over the 10 tasks: groot 2968 tokens, baseline 5309 tokens (1.8x fewer). groot also costs a one-time tool schema of 948 tokens per session. With it, the 10 tasks cost 3916 tokens (1.36x fewer). The schema pays off after a few tasks, not on one.

Method:

- 10 fixed tasks, run by `bun bench/tokens.ts`. Raw output of every call, the schema size and the totals are in `bench/results/tokens.json`.
- Tasks 1-5 run on the test fixtures (a single package and a monorepo). Tasks 6-10 run on `honojs/hono` at a pinned commit (see `spikes/README.md`). The script checks the commit.
- Count = the call text plus the output text, for every step, on both sides. For groot, the call text is the tool name and its JSON arguments.
- The tokenizer is `gpt-tokenizer` (o200k_base). It is a proxy: Claude's tokenizer is different, so the absolute numbers are not Claude tokens. Use the ratios.
- The baseline is a scripted, careful agent that gets the same answer as groot with as little reading as it can:
  - definition: `rg -n -w <name>`. The hit line already shows the declaration, which is all groot returns.
  - type: `rg`, then a read of the declaration (the whole file when it has 200 lines or fewer, else 30 lines from the doc comment).
  - references: `rg` only. Its hit lines match groot's lines with snippets. groot pages through all results (`offset`), and every page is counted.
  - diagnostics: `tsc --noEmit` for the project.
  - rename: `rg`, a read of every file (an edit tool needs it), and one `replace_all` edit per file.
- Not counted: the edit that causes the diagnostics, model reasoning, and the tool schema (reported above, once per session).

Caveats:

- groot loses or ties when `rg` already gives the answer: references of a unique name in a small project (task 3), and diagnostics when `tsc` prints one short error (task 4). References with many hits (task 8) win only a little: each groot page repeats the header.
- groot wins most on types in big files (task 7) and on rename (task 5).
- In task 9 the baseline also lists a second, unrelated `mergePath` and is wrong. groot returns only the right symbol. A real agent would read more to tell them apart; the script does not.
- Small fixtures understate the gain. The baseline cost grows with file size; groot's output does not.
- The baseline is optimistic for grep. A real agent often reads whole files and more files than the script does.

## Latency

Warm p50 per tool is 1-2 ms on the fixtures, and at most 32 ms on hono (references and rename dry run), on Node 24. Raw numbers: `bench/results/latency.json` (`bun bench/latency.ts`). The first call in a project is cold: expect about 1.5 s on hono and up to 8 s on a large monorepo. The tool says "server warming up" and asks you to retry when it takes longer than 15 s.

## Known limits

- TypeScript and JavaScript only (`.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`).
- Windows is not a v0.1 target. Paths are POSIX, and CI runs on Linux.
- The `vtsls` engine can crash on some outside edits of an open file (a vtsls bug in full-text `didChange`). groot restarts it and asks you to retry. The default engine is not affected.
- Rename through a barrel file: a named re-export such as `export { plus as add }` keeps the old public name for users of the barrel. The output names the place, so the agent can rename there next.
- A same-size edit that keeps an old modification time (`cp -p`, `rsync -t`, `touch -r`) is not seen for open files that are not the target of the call. It is seen when the file becomes a target.
- Diagnostics after an edit made outside groot may lag by about 100 ms for files groot never opened. groot waits and checks again when it sees a recent change.
- Rename refuses resource operations (file renames) and edits outside the workspace, under `.git`, or in ignored folders (`node_modules`, `dist`, `build`, `coverage`).
- After an outside edit to a file groot never opened, groot checks the shown result lines against the disk and asks again. Not caught: references on other pages, and a shift that still lands on a whole identifier.
- The text scan that opens dependent projects (before references and rename) stops at 50 000 files and skips files over 1 MB.
- `vtsls` is not bundled. Install it yourself to use `GROOT_TS_ENGINE=vtsls`.
- A workspace TypeScript without `tsserver.js` makes the server fall back to the bundled TypeScript 6. TypeScript 7 is not an engine yet.

## Develop

Open the repo in Claude Code and run `/dev`. It tells you what's next. Say yes, and it plans the item. You approve the plan with "go". Then it builds, reviews and merges the work, and moves on to the next item. It asks you only when it can't decide by itself.

You can also run the steps by hand: `/dev-build`, `/dev-ship`.

## Docs

- [Project context](docs/project-context.md): what we build, why, and in what order.
- [CLAUDE.md](CLAUDE.md): rules for agents working in this repo.

## License

[MIT](LICENSE)
