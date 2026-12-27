# groot — Project Context & Roadmap

> Status: D11 item 9 (`test-each-outline`) built, 2026-12-27: version 0.14.0 (release notes: "Release notes 0.14.0"; npm publish pending: owner). Before that: D11 item 8 (`check-fixes`) built, 2026-12-17: version 0.13.0 (release notes: "Release notes 0.13.0"; npm publish pending: owner). Before that: D11 item 7 (`several-names`) built, 2026-12-15: version 0.12.0 (release notes: "Release notes 0.12.0"; npm publish pending: owner). Before that: D11 item 6 (`usage-fixes`) built, 2026-12-12: version 0.11.0 (release notes: "Release notes 0.11.0"; npm publish pending: owner), after the first rescan of D11 item 5 (counts there). Before that: fix `clean-dist` built, 2026-12-10: version 0.10.1 (release notes: "Release notes 0.10.1"; npm publish pending: owner). The 0.10.0 tarball held a stale `dist/cli.js`; the build now cleans `dist`. Before that: D11 item 4 (`fit-habits`) built, 2026-12-10: version 0.10.0, the first release of `@apyrkh/groot` (release notes: "Release notes 0.10.0"; npm publish pending: owner). It holds D11 item 3 (`trust-fixes`, built 2026-12-10, PR #121) and item 4, on top of 0.9.0. Before that: D11 item 2 (`shell-only`) built, 2026-12-10: the MCP server is removed, the package is `@apyrkh/groot`, version 0.9.0 (release notes: "Release notes 0.9.0"; built, not published: the owner decided on 2026-12-10 that 0.10.0 is the first published version). D11 agreed and written down, 2026-12-10 (change `d11-baseline`: the usage scan v2 in `bench/usage-scan.ts`, and this plan; no product code changes). D10 items 1-7 are done and item 8 (`dogfood-rescan`) is closed by the usage scan of 2026-12-10 (counts in D10 item 8). The published version is 0.8.1 (as `groot-mcp`) until the owner publishes 0.10.0. Before that: v0.8.1 built, 2026-12-05 (the fix #115 after 0.8.0, plus the release commit `release-v0-8-1`; published on npm and tagged `v0.8.1` on 2026-12-05; release notes: "Release notes 0.8.1", after "Release notes 0.8.0"). Before that: v0.8.0 built, 2026-12-05 (D10 items 1-7: PRs #99-#106 and the fixes #107-#110, plus the release commit `release-v0-8`, no OpenSpec change, as for 0.7.0; published on npm and tagged `v0.8.0` on 2026-12-05; release notes: "Release notes 0.8.0", after "Release notes 0.7.0"). D10 item 8 (`dogfood-rescan`) was still open then. Before that: Python and Java removed on 2026-12-05 by the owner's decision (D10 item 7, `remove-frozen-languages`, PR #105): groot serves TypeScript and JavaScript, plus structure for CSS, HTML and JSON; the code is in git history and the tag `v0.7.0`. v0.7.0 built, 2026-12-05, with one API since the change `mcp-sync` (done, PR #91; the command line is the API; the MCP server has two tools, `groot` and `groot_status`, and takes the same command lines; see "One API (mcp-sync, 2026-12-04)" in D9). Before that change: (D9 items 1-5 and 8, and the fixes #81, #82, #83, #87, plus the release change `release-v0-7`, PR #86; published on npm and tagged `v0.7.0` on 2026-12-05). D9 item 6 (`dogfood-rescan`) moved to D10 (now item 8): it comes after the D10 scope is built. v0.7 (D9) planned on 2026-12-04 with the user. D8 is closed: items 2, 3, 4, 8, 9 done; item 1 closed without a merge (PR #72); items 5-7 dropped; item 10 moved to D9 item 7. D8 was planned on 2026-12-04. v0.6.0 built, 2026-12-03 (all D7 items, PRs #63-#67, plus the release change, PR #68; published on npm on 2026-12-04). Before: v0.5.0 built, 2026-12-03 (all D6 items, PRs #52, #53, #57, plus fixes #54, #55, #58, #59; published on npm on 2026-12-03). Before: v0.4.0 (all D5 items, PRs #39-#46, plus fixes #45, #47-#49; published on npm on 2026-12-02). Before: v0.3.0 (all D3 items, PRs #28-#35; first npm publish). Before: v0.2.1 built, 2026-11-30 (v0.2.0 plus all D2 trust fixes; version 0.2.1; npm publish and the real-world smoke test are the user's steps). v0.3 (D3) locked on 2026-11-30. The java-spike (S7) is done. v0.1.0 built earlier. Part A is v0.1, done.
> This file is the single source of project context for humans and agents.
> **Part A is the v0.1 scope (done). Part C is the locked v0.2 scope. Part D is v0.2.1 (done: bug fixes, no scope change) and v0.3 (locked on 2026-11-30). Part B is the roadmap after v0.7: a proposed order, nothing in it is locked.**
> **Current build order: D11** (after D10, agreed on 2026-12-10 after the first real usage scan: one shell-only product, then fixes from real use, then a rescan. D10 is done: its item 8 is closed by that scan. D9 is done; its item 6 moved to D10)
> **Judgement reset (2026-12-04):** the verdicts on groot's value from spikes S13-S18, from the D7 and D8 A/B tasks and from the session scans are provisional, not decisions. The numbers stay. Read "Judgement reset (2026-12-04)" in D9 before D8 and D9.

---

## 0. One-liner

`groot` is low-token **code navigation by a real language server** for CLI coding agents.
It has one API, a command line (`groot refs <name>`), sent in a shell, backed by real language servers (changed by `shell-only`, 2026-12-10; before: sent in a shell or over MCP, "one root interface"). The MCP server is removed, and the package is `@apyrkh/groot` (before: `groot-mcp`).

### Who it is for

- **Primary users:** CLI coding agents (Claude Code, Codex CLI, Gemini CLI, Cursor agent, and others) running in a local repo.
- **Secondary users:** the humans who install it with one line (`bunx @apyrkh/groot` / `npx -y @apyrkh/groot`).

### Why it wins (positioning)

- **Works for any agent with a shell.** Claude Code's built-in `LSP` tool only works inside Claude Code; groot is a shell command that any agent can call (changed by `shell-only`, 2026-12-10; before: "works with any MCP client").
- **Fewest tokens per answer.** Compact plain-text output, grouped and truncated with counts. Competitors return raw JSON or full source.
- **Agent-friendly addressing.** By name. A place (`<file>[:<line>[:<col>]]`) only when groot lists several matches; `at <file>:<line>` for a line. (Until `mcp-sync`: `file + line + symbol`.)
- **Zero-config for TS/JS.** It uses the project's TypeScript when it can and falls back to a bundled server.
- **Small, stable tool surface.** Serena has a large surface that clashes with other servers' tool names. groot has one command line and no MCP tools; the surface that grows is the command list (changed by `shell-only`, 2026-12-10: "small command surface"; before: "small, stable tool surface", with two MCP tools).

### Landscape (for reference)

- **Serena:** 40+ languages, symbol-level editing, Python, large tool surface.
- **cclsp:** multi-language, retries line/column combinations, rename with `dry_run`. It reports "not found" while the server is still indexing, and pylsp degrades over time.
- **mcp-language-server:** `definition` returns full source. One language server per process. Beta.
- **Claude Code `LSP` tool:** plugin-based, works only in Claude Code.

---

## 1. Locked decisions

| Topic | Decision |
|---|---|
| Positioning | A shell command for agents, tested first on Claude Code (changed by `shell-only`, 2026-12-10; before: client-agnostic MCP). The main KPI is safe refactors and precise answers; tokens are second. Some extra tokens are fine when they buy precision (the user's decision, 2026-12-02, after the `ab-test` data). All capabilities stay, as commands (`mcp-sync`, 2026-12-04; before: "all tools stay"); the README leads with refactors and claims token savings only where measured (A/B rerun: renames and multi-site callers) or for tool output, never for small lookups (user, 2026-12-02). A number measured on the 10 typed tools is history, not a claim. Old KPI until then: fewest tokens per answer |
| Target | groot does not try to beat `rg`/`tsc` on tiny repos: there, built-in CLI tools are faster and cheaper. It pays off on medium and large repos with path aliases, barrel re-exports, overloaded names and multi-file refactors. Keep formatting and heuristics simple and tune them for those cases; never add tricks to save a few tokens on tiny outputs |
| Symbol addressing | By name; a place (`<file>[:<line>[:<col>]]`) when groot lists several matches; `at <file>:<line>` for a line. groot never picks among several matches (changed by `mcp-sync`, 2026-12-04; before: `file + line + symbol`, optional `column` / `occurrence`). One exception (from `trust-fixes` `declaration-first`, owner's decision 2026-12-10; before: no exception): when the matches are exactly one top-level declaration and the rest are only members (properties, methods), groot answers with the declaration (exported, outside tests) and adds a note with the members and their ready commands. Two top-level matches stay a list. Evidence: agents chose the declaration 14 of 14 times |
| `rename` | Applies edits to disk and returns a compact summary. `--dry-run` previews (changed by `shell-only`, 2026-12-10; before: the same over MCP, through the one `groot` tool; before `mcp-sync`: the tool `lsp_rename` with `dryRun: true`) |
| LSP binary | Project's server first (`node_modules/.bin`, PATH), then the bundled default |
| Default TS engine | `typescript-language-server` (proposed, confirmed by spike S1). From v0.2, `tsgo` for workspaces with `typescript@>=7` (S4, C8 `tsgo-engine`). From v0.6 (decided 2026-12-03, S9, D7 `tsgo-default`): `tsgo` on every workspace, from a bundled TypeScript 7 when the workspace has none; on a workspace below TS 7, diagnostics come from `typescript-language-server` with the workspace TypeScript, and a config with an option TS 7 removed gets `typescript-language-server`. `GROOT_TS_ENGINE=ts-ls` is the way back |
| Language | TypeScript strict, Bun-first, Node fallback via a runtime adapter |
| Distribution | npm package with `bin`. Runs via `bunx` and `npx` |
| Package | `@apyrkh/groot`, repo `apyrkh/groot`, command `groot` unchanged (owner's decision and change `shell-only`, 2026-12-10; before: package `groot-mcp`, repo `apyrkh/groot-mcp`). The first publish of the scoped package needs `npm publish --access public` |
| Output | Plain text, not JSON. 1-based `line:col`. Paths relative to the working directory; a path outside the workspace root is absolute (changed by `mcp-sync`; before: relative to the workspace root; changed by `shell-only`, 2026-12-10: "(over MCP: the client's root)" is dropped) |
| Scope from D9 | Decided 2026-12-04 (D9): TypeScript and JavaScript only; Python and Java were frozen, and on 2026-12-05 removed by the owner's decision (D10 item 7). CSS, HTML and JSON get structure only (`outline`, `at`, `grep`; D10 item 4). The command line is the one API, and the shell is the only way to send it (changed by `shell-only`, 2026-12-10; before: the MCP server took the same command lines through one tool, `groot`, by `mcp-sync`, 2026-12-04; before that: "new features go to the `groot` shell command; the MCP server stays as it is"). This reopens the line "the CLI is not planned" by the user's decision, and replaces the D7/D8 language rules. See D9 |
| Logging | `stderr` for logs; `stdout` carries only the answer (changed by `shell-only`, 2026-12-10; before: `stdout` reserved for MCP JSON-RPC) |
| Languages | TypeScript and JavaScript only for now; CSS, HTML and JSON keep their structure commands (owner's decision, 2026-12-10). A shell command starts a fresh language server on every call, so a language fits only when its server answers a cold call in about 1-2 s; a slower server needs a daemon decision first |

---

# PART A — v0.1 MVP (locked)

## A1. Scope

The v0.1 tool surface has exactly five tools:

- `lsp_definition`: where the symbol is defined, plus its signature line.
- `lsp_references`: all uses, grouped by file, truncated with counts.
- `lsp_hover`: type signature and short docs.
- `lsp_diagnostics`: errors and warnings for given files.
- `lsp_rename`: a safe, workspace-wide rename that is applied to disk.

Languages: TypeScript and JavaScript (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`).

### Non-goals for v0.1

- No other languages. The provider interface must still allow them; see A3.
- No codeAction, auto-import, file rename, outline, workspace symbol search, or call hierarchy.
- No tree-sitter.
- No file watcher. Sync uses stat checks on each call; see A5.
- No config file. Only env vars: `GROOT_LOG`, `GROOT_TS_ENGINE`, `GROOT_TS_SERVER_PATH`.
- No Vue, Svelte, Astro, or MDX.
- No daemon and no state shared across agent sessions.

## A2. Tool contract

> **Replaced by `mcp-sync` (2026-12-04).** The input of every capability is now a command line (the `shell-command` spec in `openspec/specs/`). The output shapes below stay; the hints changed to flags (`--offset 20`, `--depth 2`, `--snippets`, `--dry-run`), and `occurrence` is gone (use `<file>:<line>:<col>`). The names `lsp_*`, `outline` and `symbol_brief` below are now internal operation names that no agent sees.

### Common input (definition, references, hover, rename)

````
file:       string   # absolute or relative to the workspace root
line:       number   # 1-based
symbol:     string   # identifier text on that line, e.g. "parseConfig"
column?:    number   # 1-based; if set, it wins over symbol search
occurrence?: number  # which match on the line (default 1)
````

### Resolution rules

1. Read the line from the synced document text, not from a stale disk read.
2. Find `symbol` with identifier word boundaries.
3. If it is not found on that line, search ±3 lines. Report it, e.g. `(resolved at line 44)`.
4. If the line has several matches and no `occurrence` is given, use the first one and add the note `(2 more on line: cols 30, 51)`.
5. If nothing is found, return a short error with the line text, so the agent can fix the call in one turn.
6. Convert to LSP coordinates: 0-based line, **UTF-16** character offset. Handle CRLF and BOM.

### Extra inputs per tool

- **`lsp_references`:**
  - `limit` (default 30) and `offset` for paging.
  - `includeDeclaration` (default false).
  - `snippets` (default true): one trimmed line per reference, at most 100 characters.
- **`lsp_diagnostics`:**
  - `files: string[]` (1..20).
  - `severity`: `error` | `warning` (default) | `all`.
- **`lsp_rename`:**
  - `newName`.
  - `dryRun` (default false).

### Output formats (target shapes; golden tests lock them)

````
# lsp_definition
parseConfig → src/config/parse.ts:42:17
  export function parseConfig(raw: string, opts?: ParseOptions): Config {

# lsp_references
parseConfig: 23 refs in 7 files (showing 1-20)
src/cli.ts
  12:9   const cfg = parseConfig(raw)
  48:3   parseConfig(text, { strict: true })
src/server/boot.ts
  7:10   import { parseConfig } from '../config'
…
+3 more → offset=20

# lsp_hover
function parseConfig(raw: string, opts?: ParseOptions): Config
Parses raw config text. Throws ConfigError on invalid input.

# lsp_diagnostics
src/cli.ts — 1 error, 1 warning
E 12:9  TS2345 Argument of type 'number' is not assignable to parameter of type 'string'.
W 30:1  TS6133 'x' is declared but its value is never read.
src/server/boot.ts — clean

# lsp_rename
Renamed parseConfig → loadConfig: 14 edits in 5 files (applied)
src/config/parse.ts: 42
src/cli.ts: 12, 48
…
````

### Output rules

- Never return raw LSP JSON.
- Strip markdown code fences from hover text.
- Cap hover text at about 1,500 characters and say how much was cut.
- Every truncation says what was cut and how to get more.
- Errors are one or two lines with a fix hint. Example: `no provider for .py (supported: ts, tsx, js, …)`.

## A3. Architecture (v0.1 shape, built for Part B)

````
groot shell command (one process per call)  ──►  ToolCore (resolve → sync → request → format)
                                     │
                     ProviderRegistry key = (workspaceRoot, languageId)
                                     │
                 LanguageProvider (ts) ──► Engine (ts-ls | vtsls | tsgo)
                                     │
                     LspClient (JSON-RPC over child stdio)
                                     │
                     DocumentStore (version, mtimeMs, size per URI)
                                     │
                     Runtime adapter (Bun.* | node:*): spawn, fs, which
````

Changed by `shell-only` (2026-12-10): the top of the sketch is the `groot` shell command, one process per call; the MCP stdio server is removed. Before: the MCP stdio server on top (the shell command was the second front end).

### Extension points (keep them clean; do not build them out yet)

- **`LanguageProvider`:**
  - file extensions and the languageId.
  - root markers.
  - engine list.
  - `initializationOptions`.
  - readiness strategy.
- **`Engine`:**
  - how to find the binary.
  - spawn arguments.
  - capability quirks.
  - Capabilities are parsed values; never assert exact shapes. For example, tsgo returns `textDocumentSync` as an object.
- **`Formatter`:** each tool's formatting is a pure function from LSP result to text. This makes golden tests and token tuning easy.
- **Operation names:** `lsp_*`, `symbol_brief` and `outline` are internal names of the core's operations since `mcp-sync` (2026-12-04). An agent sees only commands (`refs`, `def`, …). Before, they were the MCP tool names.

### Transport-agnostic core (keeps the Part B daemon + CLI option open)

**Required in v0.1** (built in `lsp-core`). The MCP stdio server was one front-end; since `shell-only` (2026-12-10) the `groot` shell command is the only one, and the core stays free of any front end. A later CLI or daemon front-end must reuse the core unchanged. v0.1 ships no CLI and no daemon.

- **`ToolCore.run(name, args, { root, signal }) → { text, isError }`:** no MCP SDK types inside the core. Only the MCP front-end maps this to `tools/call`.
- **Neutral argument spec:** each operation declares its arguments once, in one table, and they are validated against it. Since `mcp-sync` no JSON schema is derived from it: the shell front end turns a command line into these arguments, for the shell and for MCP.
- **Explicit `root`:** it is passed in on every call. The core never reads `process.cwd()` or MCP `roots`. The front-end resolves the root (see "Workspace root").
- **Registry-owned lifecycle:** `ProviderRegistry` owns idle timers and `dispose()`, and can count clients later. Only the front-end reacts to stdin close or signals.
- **Injected dependencies:** logger and runtime adapter are passed in. No module-level singletons.

### Workspace root

- The MCP front-end resolves the working directory: from MCP `roots` if the client sends them, otherwise `process.cwd()`. Since `mcp-sync` the workspace root is found from it as the shell command finds it (the nearest folder with `.git`), and both go to `ToolCore`.
- There is **one TS server per root (repo or monorepo root), not one per package.** tsserver already finds the nearest `tsconfig.json` for each file.
- A file outside every known root gets its own key: its git toplevel, or else its nearest `package.json` dir. The registry key uses `realpath`, so worktrees and symlinks get clean, separate keys.

## A4. TS engine: `typescript-language-server` vs `vtsls`

### Choice for v0.1

The default is **`typescript-language-server`**. `vtsls` is opt-in via `GROOT_TS_ENGINE=vtsls`. Both sit behind the `Engine` interface.

### Why typescript-language-server

- **Workspace TS by default.** It looks for the workspace `typescript` first, then the bundled one. This matches our "project first" rule. vtsls uses its bundled TS unless `vtsls.autoUseWorkspaceTsdk` is set.
- **A useful startup signal.** It sends `$/typescriptVersion` after init, with the version and source (`workspace` / `bundled`). We log it, and it is the first readiness signal.
- **Simple headless setup.** It is configured by `initializationOptions` (`tsserver.path`, `hostInfo: "groot-mcp"`, preferences). vtsls is configured through VS Code-style `workspace/configuration`.
- **Documented code actions and commands.** These include `source.addMissingImports.ts`, `organizeImports`, and `_typescript.applyRenameFile`. That is a good base for v0.3.

### Why vtsls stays as an option

- It is closer to VS Code's behaviour on large monorepos and project references.
- Zed and LazyVim use it by default.
- Spike S1 may still flip the default.

### TypeScript 7 caveat

- TypeScript 7 went GA on 2026-07-08. It is native, has no `tsserver.js`, and runs as an LSP via `tsc --lsp --stdio`. The command line is from community reports and is not yet in official docs.
- Both servers above need TS ≤ 6.
- **v0.1 rule:** if the workspace has `typescript@>=7`, use the bundled `typescript@6` and log a one-line warning.
- A native `tsgo` engine is planned for v0.3.

### Bundled dependencies

- `typescript-language-server` and `typescript@6`.
- Check the package size budget in S1. `typescript` is the large part.

### Spike S1 result (2026-11-29): default confirmed

Setup: Apple M3 Pro, Bun 1.4.4, `typescript-language-server` 6.1.0, `@vtsls/language-server` 0.3.0. Repos: `honojs/hono` (single package, 293 files) and `typescript-eslint` (monorepo with project references), pinned in `spikes/README.md`. Median of 5 cold runs per engine. Raw data: `spikes/results/s1-*.json`.

- **Cold start to first correct definition.** hono: ts-ls 1276 ms, vtsls 1310 ms. typescript-eslint: ts-ls 1067 ms, vtsls 1162 ms. vtsls is not faster, so the 30% flip rule is not met.
- **RSS (process tree).** After the first answer: about 930 MB on hono and 800 MB on typescript-eslint, for both engines. After references and rename: 1.4 GB (hono) and 1.2 GB (typescript-eslint), for both. No engine is 2x the other.
- **Correctness.** Both engines give the same references and rename edits as ground truth on hono (0 missing, 0 extra). On typescript-eslint both engines miss the same references (1 of 18 and 42 of 49 on the two cross-package symbols) until a dependent project is loaded (see S2). ts-ls misses nothing that vtsls gets right.
- **Workspace TypeScript.** ts-ls reports `$/typescriptVersion` with source `workspace` (hono, 6.0.3). vtsls with `autoUseWorkspaceTsdk` also uses the workspace `tsserver.js` (logged only, no notification). typescript-eslint's workspace `typescript` 6.0.2 ships no `tsserver.js`; both engines fell back to a bundled TS (ts-ls bundled 6.0.3 with a log line, vtsls its own bundled 5.9.3).
- **Package size (unpacked, prod deps).** ts-ls alone 2 MB, with `typescript@6` 26 MB. vtsls 29 MB (it bundles its own TS), with `typescript@6` 52 MB. No risk against the 100 MB flag for `release-v0-1`.
- **TS 7 caveat (checked).** With `typescript@7.0.2` in the workspace, ts-ls logs "provides no tsserver.js" and uses its bundled TS 6; vtsls does the same. Both still answer definitions. Pointing at TS 6 explicitly works: ts-ls `initializationOptions.tsserver.path` (source `user-setting`), vtsls `vtsls.typescript.globalTsdk` with `autoUseWorkspaceTsdk: false`. The v0.1 rule holds, and the fallback is automatic. groot only has to detect workspace TS 7 itself to print the warning.
- **Decision.** Keep `typescript-language-server` as default. No flip criterion is met. This confirms the "proposed" default in §1; the wording there is unchanged.

## A5. Lifecycle and sync edge cases

### Lifecycle

- **Lazy start.** Spawn on the first call for a `(root, lang)` key. Nothing starts at MCP init.
- **Cold-start readiness.** This is the most important part to get right; cclsp's "not found while indexing" bug shows why. Tuned by spike S2 (A7).
  1. `initialize` → `initialized` → `didOpen` the target file.
  2. Ready means every `$/progress` token that began has ended, plus 500 ms with no progress. Cap: 15 s. A server that sends no progress is ready 500 ms after its first diagnostics for an opened file (built in `lsp-core`). The first `$/progress` end is too early. `$/typescriptVersion` is a log signal only (vtsls does not send it).
  3. Before `references` or `rename`, scan for the identifier and `didOpen` one file per referencing or dependent project (package and spec/build), with a cap. Then wait for readiness again and query. Without this, cross-package results are silently incomplete.
  4. Retry on empty stays as a guard, with a "stable count" check for `references`. It is not the main fix.
  5. If the cap is hit, return the result plus `(server warming up, 8.2s — retry)`. Never return a silent empty answer. Expect about 1.5–2 s on a single package and about 8 s on a large monorepo.
- **Idle shutdown.** Close a server after 10 min without calls.
- **Shutdown.** On MCP stdin close or SIGTERM/SIGINT, send `shutdown`/`exit` to every child, then kill (`shutdown` reply 2 s, SIGKILL 3 s after shutdown started, whole exit capped at 5 s). No zombie processes.
- **Crash.** Restart once automatically and re-open tracked documents. On a second crash, return an error with the last stderr lines.

### Sync (`DocumentStore`)

Agents edit files with their own tools, outside groot. So disk is the source of truth.

- **Before every request:**
  - stat the target file and every open document. The open set is an LRU capped at 50, with `didClose` on eviction.
  - Not open → read and `didOpen`.
  - `mtimeMs` or `size` changed → re-read and send a full-text `didChange` with `version+1`.
- **Coarse-mtime file systems.** Comparing `size` too catches most cases. Full re-read is cheap, so when in doubt, re-read.
- **Deleted file** → `didClose` and return a clear error.
- **Ordering.** Use a per-server mutex for the sync step, so a query never runs on half-synced state. The queries themselves can run in parallel.

### Diagnostics

- Diagnostics are push-based. Cache the latest set per URI with the document version it belongs to.
- `lsp_diagnostics` syncs each file. Then it waits until the diagnostics version is at least the synced version, plus a 300 ms quiet period, with a 5 s cap.
- If the server supports pull diagnostics (`textDocument/diagnostic`), use them; this is checked from capabilities.
- ts-ls has no pull and its push has no version and skips clean files, so the TS engines pull through `typescript.tsserverRequest` (`*DiagnosticsSync`) first; the push flow above is the fallback (change `lsp-diagnostics`).

### Rename safety

1. Run `prepareRename` first. If it fails, return a clear "cannot rename here" error.
2. Accept `changes` and `documentChanges` (text edits). **Reject resource operations** (create/rename/delete files) in v0.1, with a clear message.
3. Refuse any edit outside the workspace root, or inside `node_modules` or `.git`.
4. **Pre-write guard.** Before writing, check each file's `mtimeMs` and `size` against the synced state. On any mismatch, abort the whole rename and write nothing.
5. Apply edits per file in reverse order. Write each file atomically: temp file + rename, keeping the file mode. Keep the file's line endings.
6. After writing, send `didChange` for each changed file, so the server and disk agree.

### Truncation and budgets

- Each tool has a default cap: references 30, rename list 30 files, hover about 1,500 characters, diagnostics 50 per file.
- Every cut prints its counts and the next `offset`.

### Hygiene

- **`stdout`:**
  - Only the MCP transport writes to it.
  - `console.log`/`info`/`debug` are redirected to `stderr` at startup.
  - A CI test fails on any stray stdout byte.
- **Child output.** The child's stderr is piped to our stderr with an `[lsp:ts]` prefix.
- **Log levels.** `GROOT_LOG` = `error` | `info` (default) | `debug`. `debug` also traces JSON-RPC.
- **Trust.** A server binary resolved from the project's `node_modules` is project code, at the same trust level as running the project. We document this.

## A6. Quality bar and v0.1 exit criteria

- **Tests.**
  - `bun test` with a fake LSP server for unit tests.
  - Fixture workspaces for integration: a single package and a monorepo with project references.
  - Golden snapshots for every formatter.
- **Runtimes.** Integration tests run under both Bun and Node, through the runtime adapter.
- **Exit criteria:**
  - All five tools pass on both fixtures.
  - Rename across packages is correct.
  - The stdout purity test is green.
  - `npx groot-mcp` and `bunx groot-mcp` both start on a clean machine.
  - Warm p50 latency is under 300 ms.
  - A token benchmark exists. It compares tokens per task against a `grep + read` baseline on 10 fixed tasks, and the result is published in the README.

### A6 results (v0.1.0, `release-v0-1`)

- **Five tools on both fixtures:** met. Real-engine tests and the e2e test run all five tools on the single and monorepo fixtures. Rename across packages (including the spec project) is covered by `lsp-rename` tests.
- **Stdout purity:** met. The e2e test checks every stdout line is JSON-RPC, on Bun and Node, in CI.
- **`npx` and `bunx` start on a clean machine:** met. `bench/smoke-install.sh` packs the tarball and runs `npx -y -p <tgz> groot-mcp` and `bunx --package <tgz> groot-mcp` with an empty HOME and empty npm and bun caches. Both start, list 5 tools, and answer a definition call. It runs locally (macOS, Node 24) and in the CI `e2e-node` job (Linux, Node 22 and 24).
- **Warm p50 under 300 ms:** met. Warm p50 is 1-2 ms per tool on the fixtures. On hono it is 1 ms for definition and hover, 3 ms for diagnostics, 25 ms for references and 32 ms for a rename dry run. Worst p95 is 130 ms (diagnostics on the single fixture); single outliers up to about 570 ms (first call after a rename or references on a fresh project state). Raw: `bench/results/latency.json` (`bun bench/latency.ts`, 30 runs, Apple M3 Pro class, Node 24).
- **Token benchmark:** met. 10 tasks, `bench/tokens.ts`, tokenizer `gpt-tokenizer` o200k_base (a proxy). Total groot 2968 tokens vs baseline 5309 (1.8x fewer); plus a one-time tool schema of 948 tokens per session. Per task: definition 2.3x (fixture) and 4.9x (hono), hover 4.7x and 15.9x, references 0.96x (small monorepo, a tie), 1.3x and 1.8x (hono), diagnostics 0.54x (small fixture, groot loses) and 1.06x (hono), rename 4.5x. Raw: `bench/results/tokens.json`. Table, method and caveats are in the README.

## A7. Spikes before or early in implementation

- **S1. Engine bake-off.** Compare ts-ls and vtsls on two real repos, one of them a monorepo with project references. Measure:
  - cold start to first correct answer,
  - RSS,
  - cross-package references and rename,
  - package size.
  The outcome confirms or flips A4.
- **S2. Readiness signals.** Check which signals each engine really emits (`$/progress`, diagnostics timing) and tune the A5 algorithm.
- **S3. Runtime parity.** Check that `Bun.spawn` and `node:child_process` stdio framing behave the same under load, including large `didChange` payloads.

### Spike results (2026-11-29)

Raw data in `spikes/results/`. Scripts and pinned repos in `spikes/README.md`.

**S1 (engine).** See A4 "Spike S1 result". Default confirmed.

**S2 (readiness).** 10 cold runs per engine per repo, plus 10 runs of the A5 algorithm, plus 10 runs of the changed algorithm.

- **Signals, both engines:**
  - `window/workDoneProgress/create` + `$/progress` begin/end arrive in every run. First begin at about 160-200 ms.
  - There are many progress tokens, not one: 7 (hono) to 9-10 (typescript-eslint). Each begin has an end.
  - `publishDiagnostics` for the opened file arrives in every run, at about 1.1-1.8 s.
  - `$/typescriptVersion`: only ts-ls (10 of 10 runs). vtsls never sends it.
  - First correct definition: hono 344 ms (ts-ls) and 425 ms (vtsls); typescript-eslint 1.35 s and 1.30 s.
  - Last progress end (project fully loaded): hono about 2.7-2.8 s; typescript-eslint about 7.5-7.7 s.
- **The A5 algorithm fails.** The first `$/progress` end comes at about 0.8-1.1 s, before the project is loaded. All 40 first `references` answers (10 runs x 2 engines x 2 repos) were silently incomplete, none was empty. 0 "warming up" notes were shown. Retry on empty never fires because the answer is not empty. Definition after the first progress end was right in all runs.
- **Second package opened later.** Its definition is right in 5-7 ms (hono) and about 400 ms (typescript-eslint) with no wrong answer.
- **Cross-package references.** `tsserver` only searches projects it has loaded. In typescript-eslint, `references` on a symbol in `type-utils` stays incomplete forever (42 of 49 missing) until one file of each dependent project is opened. In hono, the test project (`tsconfig.spec.json`) is not loaded until a test file is opened. This is the same for both engines.
- **Tested change (`spikes/s2-variants.ts`):** wait until every progress token has ended plus 500 ms quiet (about 1.4-1.8 s), then query. This alone is not enough (0 of 10 runs fully correct on both repos). Adding "open one file per referencing project" (found by a text scan for the identifier, grouped by package and spec/build) gave 0 missing references in 10 of 10 runs per engine per repo, at 0.6-0.75 s per symbol.
- **Recommended A5 changes for `lsp-core`/`document-sync`:**
  1. Readiness is "all progress tokens ended and 500 ms quiet", not "first `$/progress` end". Keep the 15 s cap. Expect 1.5-2 s on hono, 8 s on typescript-eslint. Use the real numbers for the "warming up" message.
  2. Before `references` and `rename`, scan for the identifier and `didOpen` one file per referencing project (package and spec/build), with a cap. Then query. Without this, results are silently incomplete.
  3. Retry on empty stays as the guard, but it is not the main fix. Add "stable count" as a second check for `references`.
  4. Do not rely on `$/typescriptVersion` for readiness; vtsls does not send it. It is a log signal for ts-ls only.
  5. Compare URIs by decoded path (see S3 notes).

**S3 (runtime parity).** 20 runs per case, 3 combos: Bun.spawn on Bun, node:child_process on Node 24, node:child_process on Bun 1.4.4. Targets: an echo server and the real ts-ls.

- **Parity: yes.** All 18 cases passed 20 of 20 in all 3 combos, with the same message digests. Cases: `didChange` of 1 KB, 64 KB, 1 MB, 10 MB; 200 requests in flight; header and UTF-8 character split across writes; replies written in 1-13 byte chunks; 5 MB of stderr per message; clean shutdown; SIGTERM and SIGKILL with no zombie; ts-ls first definition, `didChange` of the same sizes, 200 definitions in flight, and shutdown with no leftover tsserver processes. No hang, loss or reordering. No workaround was needed.
- **Latency.** Bun.spawn on Bun and node:child_process on Bun are within 1.0-1.1x of each other. node:child_process on Node 24 is about 1.5-1.7x slower on small echo messages (about 30-47 ms against 17-29 ms; ts-ls requests are not affected, 1.0x on cold definition and 10 MB `didChange`). One case is above 2x: replies in many tiny chunks, 54 ms on Node against 19 ms on Bun (2.8x). This is an echo artefact; ts-ls replies are not chunked like that.
- **Adapter notes for `lsp-core`:**
  1. One `node:child_process` backend is enough for both runtimes. Bun.spawn is optional, not needed.
  2. Write framing with one buffer per message. With `node:child_process`, respect `write()` returning false (wait for `drain`). With `Bun.spawn`, call `stdin.flush()`.
  3. Read with a chunk list, not repeated `Buffer.concat` per chunk, for 10 MB messages.
  4. Always drain stderr (even if you ignore it), or a chatty server blocks.
  5. `pathToFileURL` differs: Bun leaves `@` unescaped, Node writes `%40`. Servers answer with `%40`. Compare URIs by decoded path (`fileURLToPath`), never as strings.
  6. Shutdown: `shutdown`, `exit`, then wait up to 3 s, then SIGKILL. ts-ls left no tsserver child behind in 20 of 20 runs.

### Spike S11 result (2026-12-03): symbol move through LSP is not reliable

D7 item 6 (`move-symbol-spike`). Script `spikes/s11-move-symbol.ts`, raw data `spikes/results/s11-move-symbol.json`. typescript-language-server 6.1.0 (TS 6 from the workspace), tsgo 7.0.2, macOS arm64. Repos: hono and typescript-eslint at the pinned SHAs, copied for each run (the clones are not touched). A case passes only if the repo's own `tsc` reports no new error, the symbol is declared once, and the old file no longer declares it. 4 cases per repo, 8 per engine.

- **tsgo: 0 of 8.** `initialize` lists only `quickfix`, `source.organizeImports`, `source.removeUnusedImports`, `source.sortImports` and `source.fixAll` as code action kinds, and no `executeCommandProvider`. `textDocument/codeAction` returns an empty list for `refactor.move`, for `refactor`, and with no filter. There is no move refactor, so tsgo cannot do this. Not reliable.
- **ts-ls: 5 of 8.** It offers only "Move to a new file" (`refactor.move.newFile`). "Move to file" (existing target) is not offered, so the target is always a new file next to the old one, named after the symbol (`src/utils/encodeBase64Url.ts`). It cannot move into an existing file. Not reliable.
- **The request that worked on ts-ls:**
  - `textDocument/codeAction` with the range of the declaration name and `context.only: ["refactor.move"]`. The answer is one action with no `edit`, only a `command`.
  - `workspace/executeCommand` with `_typescript.applyRefactoring` and the action's own `arguments` (file, 1-based start and end of the name, refactor and action names `Move to a new file`).
  - The command returns `null`. The edit arrives as a server request `workspace/applyEdit`, which the client must answer with `{ applied: true }`. The edit is plain text edits for the importers, the old file and the new file (the new file is created by text edits on a file that does not exist yet; no `create` resource operation). groot has no `applyEdit` handler today.
- **Per case, ts-ls:**
  - hono function `encodeBase64Url` (utils/encode.ts): fail, 4 new errors, all in `*.test.ts` files still importing the old path.
  - hono class `HTTPException`: fail, 10 new errors in 8 `*.test.ts` files (15 files were edited, the tests were not).
  - hono `raw` (barrel re-export by `helper/html`; hono has no path alias): pass.
  - hono `parseBody` (local helpers, consts and types in the old file): fail, 1 new error in `body.test.ts`. The local dependencies were handled right.
  - typescript-eslint `isTypeNeverType`, `NotSupportedError` (class), `isTypeAnyType` (barrel `export *` and package-name alias), `isNullableType` (local const and imports): all pass. These symbols have no importer in a test project, so this does not test the failure above. The baseline has 1 error that exists before the move.
- **Why ts-ls fails:** every failure is the same. tsserver updates importers only in the project of the file it moves. hono's tests are a second project (`tsconfig.spec.json`), and their imports stay on the old path. Opening every importer first (all files that name the symbol) gave the same 4 errors, so it is not a groot readiness problem. The importers in the other project would have to be fixed by a second step that groot cannot do without language rules.
- **Decision for the next build order:** do not build a `lsp_move_symbol` tool. tsgo has no refactor. ts-ls leaves broken imports in a second project, and can only create a new file, so the agent would still run `tsc` and fix by hand, which is the work the tool should remove. A tool could add value only after a server fix (tsserver updating all projects, or "Move to file" in ts-ls). Revisit when a new typescript-language-server or tsgo release lists `refactor.move` kinds: the spike script re-runs in about 10 minutes at $0.

## A8. Build order

### Rules

- Each item is one OpenSpec change, on a branch with the same name, merged by one pull request.
- The state lives in OpenSpec and git, not here:
  - an item is **in progress** while its branch exists;
  - it is **done** when its change is archived on `main`.
- An item can start only when its `needs` are done.

### Items

1. `scaffold` (needs: —) — package with `bin`, strict tsconfig, lint, `bun run verify`, runtime adapter, stderr logger, MCP stdio server with no tools, stdout purity test, CI on Bun and Node. Done when: `bunx` and `npx` start it and an MCP client lists zero tools.
2. `engine-spikes` (needs: scaffold) — spikes S1–S3 (A7). Scripts go in `spikes/`, not in `src/`. Done when: results are written into A4/A7. A change of the default engine goes to the user.
3. `lsp-core` (needs: engine-spikes) — A3 architecture (including the transport-agnostic core), the TS provider, the lifecycle part of A5, and a fake LSP server for tests. Done when: start, readiness, restart and exit are tested against the fake server and the real engine, and `ToolCore` has no MCP SDK imports and never reads `process.cwd()`.
4. `document-sync` (needs: lsp-core) — the A2 resolution rules and the sync part of A5. Done when: tests cover outside edits, drifted lines, several matches on a line, and non-ASCII lines.
5. `read-tools` (needs: document-sync) — `lsp_definition`, `lsp_hover`, `lsp_references`, with formatters and golden tests. Done when: golden tests pass on the single-package and monorepo fixtures.
6. `lsp-diagnostics` (needs: document-sync) — the diagnostics part of A5. Done when: a file edited on disk gets fresh diagnostics in the same call.
7. `lsp-rename` (needs: document-sync) — the rename-safety part of A5. Done when: a rename across packages is correct, and a concurrent edit aborts it with nothing written.
8. `release-v0-1` (needs: read-tools, lsp-diagnostics, lsp-rename) — the A6 exit criteria, the token benchmark, README install lines, a clean `npm pack`. Done when: A6 holds. Publishing to npm is the user's step.

---

# PART C — v0.2 "Agent-native" (locked)

Re-planned on 2026-11-29, after the v0.1 benchmark and a real-world test. Part A rules (A2 resolution, A3 architecture, A5 lifecycle and sync) still apply unless this part changes them.

## C1. Inputs

- **Token benchmark (A6):** 1.8x fewer tokens overall. Losses: diagnostics on the small fixture (0.54x, the `— clean` lines) and references on the small monorepo (0.96x, a tie).
- **Real-world smoke test** on a private TypeScript repo with barrel re-exports (`export *`) and path aliases:
  - All 5 tools were right, with 0 misses.
  - `lsp_references` and `lsp_rename` skipped shadowed local functions and string literals that `rg` matched.
  - A rename across 13 files used about 40x fewer tokens than Read + Edit.
  - `lsp_references` with `snippets: false` used about 200 tokens instead of 1.2k (85% less).
- **TS 7 native server:** `tsc --lsp --stdio` (7.0.2) lists every provider groot needs: definition, typeDefinition, implementation, references, rename with prepare, hover, pull diagnostics, documentSymbol, workspaceSymbol, callHierarchy and codeAction. RSS and correctness are not measured yet (S4).

## C2. Decisions at this re-plan (taken with the user)

- **Shared daemon + CLI: measure first.** Neither is in v0.2. The daemon stays in v0.5.
  - A daemon only removes *duplicate* servers on the same root. It does not make one server smaller.
  - Worktrees are separate roots (keys use `realpath`), so parallel agents on worktrees share nothing.
  - Claude Code subagents use the parent session's MCP servers, so one session runs one groot process. S5 checks this.
  - The TS 7 native engine may cut RSS in every session, which a daemon cannot do.
  - **Reopen the daemon** (opt-in, MCP only, in v0.3) only if both are true: S4 shows the TS 7 engine does not halve RSS or cannot become the default, and S5 shows 2 or more groot servers on the same root in normal use.
  - **No CLI front-end.** Without a warm daemon each call costs 1–8 s, and the Codex and Claude Code Linux sandboxes block Unix sockets from Bash. §1 does not change.
- **`lsp_references` snippets: auto.** `snippets` stays a boolean. When it is not given, snippets are on when the whole result has 10 refs or fewer, and off above that. This uses the total count, not the page, so a long result keeps the compact form on every page. When they are off, the output uses a compact form (C4) and one hint line.
- **Python provider stays in v0.2**, as the last item before the release. It is not bundled: groot finds it in the project venv (`.venv/bin`, `venv/bin`), then PATH. If none is found, the error says how to install it.

### Plan choices (no locked decision changes)

- Type definition and implementations are a `kind` argument on `lsp_definition`, not two new tools. The default keeps the v0.1 meaning. This keeps the tool surface small.
- New compound tools use plain names (A3): `outline`, `symbol_brief`, `groot_status`. `lsp_workspace_symbol` is pure LSP.
- The routing guide ships as MCP server `instructions`, an MCP prompt and resource, and a `SKILL.md` file in the package. There is no `groot-mcp skill install` subcommand: the bin only runs the MCP server.
- Output shapes change on purpose in v0.2 (pre-1.0). Golden tests are updated; the v0.1 shapes are not kept.

## C3. Spikes

- **S4. TS 7 native engine.** Same method as S1, on hono and typescript-eslint:
  - cold start to first correct answer;
  - process-tree RSS after the first answer and after references and rename;
  - correctness against ground truth, including cross-package references with and without opening dependents (A5 step 3);
  - readiness signals (`$/progress`, pull diagnostics);
  - behaviour on a TS 6 workspace.
  The outcome is a proposed rule for the v0.3 `tsgo` engine (for example: default when the workspace has `typescript@>=7`). Moving the engine into v0.2 goes to the user.
- **S7. Java language server.** Which server a future `java-provider` (C9) should use: jdtls or Oracle's NetBeans-based server. Same method as S1 and S4, on a pinned Maven multi-module repo and a Java 25 fixture. The outcome is a recommended default engine and a proposed scope rule for `java-provider`; the decision stays with the user.
- **S5. Duplicate servers in real use.** A script (`bench/procs.ts`) lists running groot processes, their roots and their process-tree RSS. The user runs it during normal multi-session work for about a week. Record: the most groot processes at one time, how many share a root, total RSS, and whether subagents reuse the parent's process.

### Spike S5 result (2026-11-29): no duplicates, week of sampling dropped

- **Workflow.** The user runs one Claude session per repo, or separate worktrees. Each root then has one session, so one groot server. Same-root duplicates cannot happen by design, and a week of samples would only confirm that.
- **Subagents share the parent's process.** Test: Claude Code 2.1.332, headless (`claude -p`), groot as a stdio MCP server, on a copy of the single fixture. The parent and two parallel subagents each called `groot_status`, and the subagents also called `lsp_hover`. All three reported the same groot pid and the same single TS server (581 MB). `bench/procs.ts`, sampled every 2 s during the run (7 samples), never saw more than 1 groot process or 1 server for that root, and marked 0 roots `DUPLICATE`.
- **Not checked:** other clients (Codex CLI, Cursor, Gemini CLI), Claude Code agent teams, and two different clients open on one repo.
- **For C2.** The S5 half of the daemon reopen trigger is not met, so the daemon stays in v0.5 whatever S4 shows. The real memory cost for this workflow is one server per worktree, which a daemon cannot share. A lighter engine (S4) is what helps there.

### Spike S4 result (2026-11-29): tsgo is fast and correct, but does not halve RSS on both repos

- **Setup.** TS 7.0.2 native server (`tsc --lsp --stdio`, started through `typescript7/bin/tsc`, one native process) against typescript-language-server 6.1.0 (TS 6.0.3). macOS arm64, Apple M3 Pro, 18 GB, Node 24.18.1 (the `node` that starts tsgo; the `versions.node` field in the JSON is Bun's Node-compat version), Bun 1.4.4. hono and typescript-eslint at the S1 pinned SHAs, the S1 ground truth (3 symbols per repo). 5 cold runs per engine per repo, engines alternated, medians. Scripts and raw results: `spikes/s4-tsgo.ts`, `spikes/results/s4-*.json` (paths redacted). One platform only; v0.3 must check Linux in CI.
- **Cold start** (spawn to first correct definition):
  - hono: tsgo 131 ms, ts-ls 1294 ms.
  - typescript-eslint: tsgo 101 ms, ts-ls 983 ms.
- **RSS** (whole process tree, MB):
  - hono: after first answer 201 vs 951; after all symbols with dependents open 300 vs 1574 (tsgo is 19%).
  - typescript-eslint: after first answer 120 vs 810; after all symbols 851 vs 1269 (tsgo is 67%; the 5 runs were 1219, 819, 846, 851, 916). The growth comes after dependents are opened (120 MB after the first answer).
- **Correctness** (15 symbol queries per engine per repo):
  - Missing references and missing rename edits: 0 for both engines on both repos, with dependents open. `prepareRename` answered 15/15 for both.
  - Without dependents (decl file and one usage file open): hono 0 missing for both. typescript-eslint: tsgo 0 missing, ts-ls 43 missing per run (`isTypeAnyType` gets 7 of 49 refs, `getParserServices` 17 of 18). So tsgo does not need A5 step 3 on typescript-eslint. On hono the readiness phase, which opens only the declaration file, shows both engines missing the spec-project references until a test file is opened, so step 3 stays useful for tsgo.
  - Extras: hono, 3 doc-comment `{@link}` mentions per run, same for both engines (as S1). typescript-eslint: 134 extra references per run for `getParserServices`, identical on both engines. Three were checked by hand (`await-thenable.ts`, `consistent-return.ts`, `consistent-type-assertions.ts` in eslint-plugin): all are real imports and calls through the `../util` barrel, which re-exports it as `export const { getParserServices } = ESLintUtils`. The ground truth does not follow that destructured re-export. It is a gap in the ground truth, not an engine bug. No tsgo bug found.
  - Rename edits equal the references in every run. tsgo's `prepareRename` answers `{range, placeholder}`; ts-ls answers a plain range.
- **Readiness: the A5 rule does not work unchanged for tsgo.** The shipped `Readiness` (quiet 500 ms, cap 15 s) fed from the client. The readiness phase was re-run on the same day after a harness fix: the first run matched `publishDiagnostics` URIs as raw strings, and servers escape `@` in the checkout path as `%40`, so no push was counted for ts-ls (groot's shipped handler compares decoded paths and is not affected). The numbers below are from the fixed run. The bakeoff phase still used the old match; that only changed how long ts-ls waited before its queries, and its answers were complete.
  - ts-ls: `$/progress` and push diagnostics in 5/5 runs; ready after 1217 ms (hono) and 1365 ms (typescript-eslint), 0 caps. Works unchanged.
  - tsgo: 0 `$/progress`, 0 `workDoneProgress/create`, and 0 `publishDiagnostics` for opened source files (it only pushes empty diagnostics for tsconfig files; checked again by hand with a decoded-path match). The rule never becomes ready and waits the full 15 s cap, every time (5/5 runs, both repos). Answers were still complete after dependents (5/5), so the cap is wasted time, not wrong data.
  - Declaring the pull-diagnostics client capability (`tsgo+pullcap`) changes nothing: tsgo still pushes nothing for sources.
  - Pull diagnostics work without the client capability: `textDocument/diagnostic` for the opened file answered in 69 ms (hono) and 37 ms (typescript-eslint); for the dependents (`tsgo+pullrule`) 113 and 109 ms. `tsgo+pullrule` did not declare the client capability; `tsgo+pullcap` shows that declaring it changes nothing. With "ready = the pull answer" (`tsgo+pullrule`) the references after dependents were complete 5/5 on both repos. The smallest change is therefore: when the server has `diagnosticProvider` and sends no progress, ready = the answers to `textDocument/diagnostic` for the files groot just opened.
  - **v0.3 engine requirement:** the `tsgo` engine must ship this pull-diagnostics readiness rule; with the shipped rule alone every first query waits the 15 s cap. This item does not change A5 or `src/lsp/readiness.ts`; the change belongs to the v0.3 engine work.
- **TS 6 workspaces.** `tsc --noEmit -p` with TS 6.0.3 and TS 7.0.2 on hono (build, spec) and on build and spec of 3 typescript-eslint packages: no `TS5xxx` option or config errors from either, and tsgo sent no config warnings over LSP (its only error-type log per run is `error handling method 'exit': EOF` after `exit`, which is harmless). The error codes and counts are equal on 6 of 8 configs. The other 2: hono spec has 4 TS 7-only errors (2 unused `@ts-expect-error`, 2 overload mismatches, all in tests), and eslint-plugin build has the same total (1424) but 4 `TS2345` turned into 4 `TS2739`. The typescript-eslint packages were not built, so both versions report many `TS2307`/`TS6305` for missing project outputs; they do match. TS 7 is 3.6-6.3x faster on these configs (median 5.8x, one run each).
- **TS 7 workspace and encoding** (`ts7-ws` copy with a line holding an astral character and an accented letter before the call):
  - Definition, references, `prepareRename`, rename and hover are correct on both engines. Columns are UTF-16 (38, not the UTF-8 offset 41). tsgo reports `positionEncoding: "utf-16"` and honours the client's `general.positionEncodings`.
  - ts-ls still falls back to its bundled TS 6 here, as in S1.
  - Capability shape differences: `textDocumentSync` is an object on tsgo (`{openClose, change: 2, save}`) and a number on ts-ls; tsgo adds `positionEncoding` and `diagnosticProvider`; ts-ls has `executeCommandProvider`. `parseCapabilities` handles all of them; the only parsed difference is `pullDiagnostics` (tsgo true, ts-ls false).
  - Hover is plaintext on tsgo (it takes the first format the client lists) and markdown on ts-ls.
  - tsgo answers `shutdown` with `-32602 InvalidParams: expected no params, got null` if it carries `params: null` (rechecked by hand; with no `params` it answers `result: null`). groot's client already sends no params: `src/lsp/server-handle.ts:334` calls `client.request("shutdown")` and `:337` `client.notify("exit")` with no params; `src/lsp/client.ts:80` and `:99` put `params: undefined` in the message, and `JSON.stringify` (`src/lsp/framing.ts:8`) drops it. **v0.3 note:** keep it that way, and lock it with a test when the `tsgo` engine lands.
  - Install size: tsgo 30 MB (4 MB package + 26 MB platform binary) vs ts-ls with TS 6 about 26 MB. Not decisive.
  - Clean exit: the process tree was gone 3 s after `shutdown` in 10/10 runs per engine.
- **Proposed v0.3 `tsgo` engine rule** (proposal, not decided; the user decides):
  - Use tsgo when the workspace has `typescript@>=7`. Keep ts-ls otherwise, and offer `GROOT_TS_ENGINE=tsgo` as the opt-in for TS 6 workspaces. By the S4 aids, all conditions for "default for all workspaces" hold on macOS (0 missing, cold start 0.1x, no config errors, readiness works with one small change), so the default for TS 6 workspaces too can be decided after Linux CI.
  - Readiness for tsgo: the pull-diagnostics rule above. Keep opening dependents (A5 step 3); it is cheap with tsgo and needed on hono.
  - Add a fallback to ts-ls when tsgo fails to start.
- **Found in `tsgo-engine` (v0.3 item).** With `includeDeclaration: false`, tsgo leaves out the import specifiers from references (single fixture `add`: 2 refs, ts-ls 4); with the declaration both list them. This is the raw `textDocument/references` answer of `tsc --lsp --stdio` 7.0.2, not groot. Rename edits are equal. Resolved after v0.2 item 5 (`fix-references-declaration`): groot now always asks with the declaration and drops the definition targets itself, so tsgo lists import lines like ts-ls, and the answer no longer depends on the position asked from (a real-repo eval showed ts-ls kept the declaration when asked from a use site).
- **For C2: tsgo halves RSS vs ts-ls: no.** hono 300 MB vs 1574 MB (19%, yes); typescript-eslint 851 MB vs 1269 MB (67%, no). The aid "tsgo at 50% or less on both repos" fails on typescript-eslint. Per the S5 result the daemon stays in v0.5 whatever this says.
- **Recommendation for the user (not applied).** The aids ask for "default for all workspaces" and "halves RSS" together before suggesting that the engine moves into v0.2, and the second fails. So I do not recommend a move on these numbers. Cold start is 10x faster and the memory is 19-67%, so you may still want it earlier; that is your call. C2, C6, C8 and §1 are unchanged.

### Spike S6 result (2026-11-29): basedpyright is the default Python server, pyright the fallback

- **Setup.** `pyright` 1.1.414 and `basedpyright` 1.40.2 (npm; the pip packages ship the same code), started as `<name>-langserver --stdio`. Script `spikes/s6-python.ts`. The Python fixture (`test/fixtures/python`, 5 modules) and `pallets/click` at `08b803cf` (17 files, 12.8k lines). macOS arm64, Apple M3 Pro, Node 24, Bun 1.4.4. Python 3.9 on the host; no venv was needed for these checks.
- **Capabilities** (both answer): definition, typeDefinition, references, rename with prepare, hover, documentSymbol, workspaceSymbol, callHierarchy, and `textDocument/diagnostic` (pull) and push diagnostics. **Difference: only basedpyright has `textDocument/implementation`** (pyright answers `-32601`). Without it, `lsp_definition` with `kind: implementation` would fail on Python.
- **Cold start** (spawn to first correct definition, 3 runs each): fixture 282 ms (pyright) vs 262 ms (basedpyright); click 700-770 ms vs 330 ms. Whole-workspace load on click (last progress end, plus 500 ms quiet): about 1.8 s on both. RSS: 158-164 MB on the fixture, 370-396 MB on click after the load, the same on both and unchanged after references.
- **Correctness.** Same answers on the fixture and on click for definition, references (10 for `ClickException`), rename edits and call hierarchy. basedpyright's `recommended` mode, its default, adds many warnings (`reportImplicitOverride`, `reportUnannotatedClassAttribute`) to the fixture. The language-server setting `typeCheckingMode` did not change this when a `[tool.pyright]` section exists; the project config decides. groot sends `standard` as the setting, for projects without a config.
- **What both servers need (found here).**
  - By default (`openFilesOnly`) they know only open files for rename and `workspace/symbol`, and references find uses only in files they have parsed (`ClickException`: one file instead of three). `diagnosticMode: "workspace"` fixes all three, once the load has ended (the A5 readiness rule waits for that). The Python engine sets it, so Python has no "open the dependents" step (one project per workspace).
  - A references or implementation request is reported as its own progress (`Finding references`). It made every next call wait the 500 ms quiet period (p50 515 ms). The engine marks such progress with `ignoreProgress`; p50 is then 1-5 ms.
  - `documentSymbol` is hierarchical when the client says so. Import bindings and class attributes set through `self` are listed as variables, so the provider hides the first and labels the second `field`.
  - Imports of installed packages resolve through the interpreter: the engine sends `python.pythonPath` of the project venv (`.venv/bin/python`, `venv/bin/python`) when there is one.
- **Result.** Default `basedpyright`, then `pyright` when only that is installed (it lacks `kind: implementation`, which then reports "no implementation support"). `GROOT_PY_ENGINE=pyright|basedpyright` and `GROOT_PY_SERVER_PATH` override. The server is never bundled (C2): groot looks in `.venv/bin`, `venv/bin`, `node_modules/.bin`, then PATH.

### Spike S7. Java language server (2026-11-30): jdtls recommended as the default (the user decides); Oracle's server is not ready for multi-module repos

- **Setup.** macOS arm64, Apple M3 Pro, 18 GB, Bun 1.4.4. Servers: jdtls 1.63.0 (brew; reports `1.63.0-SNAPSHOT`) and Oracle "Java Platform Support" (`Oracle.oracle-java` 27.0.1, NetBeans-based; the vsix has no GitHub release file, so it comes from Open VSX; started as `nbcode.sh --jdkhome <jdk> --userdir <dir> --start-java-language-server=stdio`, which works headless over stdio). Both ran on `openjdk@25` 25.0.5.1 (brew, through `JAVA_HOME`; the brew jdtls formula also pulled in the latest `openjdk`, which was not used). Test repo: apache/logging-log4j2 tag `rel/2.26.1`, commit `dd0f9d255e24e6bcc13bd2641407a409c0524803` (Maven, 36 modules with main Java, 1378 main files; JDK 17+ target, so not Java 25 itself). Symbols: interface `MessageFactory` (14 implementors in 4 modules, used in 9), method `Appender.ignoreExceptions`, class `ThreadContext` (used in 17 modules). Java 25 fixture: `spikes/fixtures/java25`. Scripts: `spikes/s7-java.ts`, `spikes/s7-extras.ts`; raw results `spikes/results/s7-*.json`. 3 cold runs per server (a new `-data` or `--userdir` folder each run, warm `~/.m2`), plus 1 warm run on the kept folder.
- **Cold start** (spawn to first correct definition, with the Maven import; medians):
  - jdtls: 13.2 s cold (`initialize` answers in 1.3 s; `ServiceReady` at 12.0-13.0 s), 2.7 s warm. The very first run on this repo (empty `~/.m2` for the plugins) took 62.9 s because of dependency downloads (`s7-log4j-jdtls-first-run.json`).
  - Oracle: 69.4 s cold (the "Indexing completed." message at about the same time), 5.0 s warm (the index message then comes at 104 s).
- **RSS** (process tree, after first answer and after all queries): jdtls 2027 and 1787 MB (warm: 1449 and 1510 MB); Oracle 1269 and 1259 MB (warm: 518 and 812 MB). Both trees were gone 3 s after `shutdown` in 8/8 runs.
- **Capabilities.** jdtls answers all of them: definition, typeDefinition, implementation, references, rename with prepare, hover, documentSymbol (flat `SymbolInformation` in these runs, not hierarchical, because the spike client did not declare hierarchical support in the main run), workspaceSymbol, callHierarchy, and push diagnostics (no pull; it pushed 459 files). Oracle declares the same set, push only, and pushed 2 files.
- **Correctness** (jdtls; same in all 3 runs; truth = every file with the word, so prose hits count as "missing"):
  - Interface `MessageFactory`: references in 55 of 57 files, all 9 modules. The 2 misses are a string literal in a code generator and a fully-qualified `@see`. Implementation: 14 of 14 files (transitive, 4 modules). Rename: 56 edits in 56 files, 9 modules.
  - Class `ThreadContext`: references in 127 of 140 files, 16 of 17 modules; 4 sampled misses are prose, a comment and a string. 24 files are Javadoc `{@link}` hits the code-only truth skips (as in S1, not errors). Rename: 128 edits, 16 modules.
  - The method's text truth is too noisy (same name on unrelated types): 7 files, 2 modules, rename 10 edits, `incomingCalls` 8. No hand check done.
  - Oracle after "Indexing completed.": interface references in 17 of 57 files and 2 of 9 modules, implementation 11 of 14 (1 module), class references 8 of 140 files (1 of 17 modules), method references 0 after 180 s of polling and no hover. Likely cause (not verified): the log4j modules have published release versions, so NetBeans resolves sibling modules as jars from Maven Central, not as source. `typeDefinition` on the interface was empty.
- **Java 25 fixture** (definition, hover, implementation, references, rename, diagnostics; `javac --release 25` compiles it with 0 errors):
  - Both servers: 0 false errors on 8 files. Compact source file with instance `main` (JEP 512), statements before `super(...)` (JEP 513), switch patterns on a sealed interface with records, `ScopedValue`, and `import module java.base` (JEP 511): all pass, with one exception below. Primitive patterns are preview in 25 and were not tested.
  - jdtls: `definition` of `List` that comes from `import module java.base` answers empty (hover works). This is only the module import; definition of the same type through a normal import was not tested. Oracle: all pass.
  - Control: jdtls reports a type error put into an open buffer in 0.6 s; Oracle reported none within 20 s (it may need a save).
- **Readiness.**
  - jdtls: `$/progress` (14-21 tokens: Initialize Workspace, Building, Searching..., Publish Diagnostics) and `language/status` (`Starting` many times with the import step text, `ProjectStatus`, `Started`, `ServiceReady`). **`ServiceReady` is the real readiness signal** (12-13.5 s cold, 1.6 s warm). The shipped 500 ms quiet rule did not fire early: the "Initialize Workspace" token stays open for the whole import. It fired late: 33 s cold and 7.6 s warm (background tasks keep starting), and 16.4 s in the main runs, which is the 15 s cap plus a call. Answers were complete when it fired and also when the cap hit (the server queues requests until the import ends: the first references call waited 8.4 s and was complete). So the cap is too short for log4j but costs time, not correctness. A first-ever import took 63 s.
  - Oracle: no `language/status`. `$/progress` has 40 tokens ("Collecting workspace projects", then "Priming <module>" for each module, about 1 s each). **The quiet rule fires early**: at 4.4-4.7 s, during priming, and the references call at that moment answered empty in 3/3 runs (0 of 57 files). The only "done" signal is `window/showMessage` "Indexing completed." (about 69 s); even then answers were incomplete (see above).
- **Needs.**
  - `-data` (jdtls) is required and per workspace: a folder it fills with `.metadata` (254 MB for log4j). Keeping it cut the start from 13 s to 1.6-2.7 s. Proposed place: `<cache>/groot-mcp/java/jdtls/<hash of root>` outside the repo. Oracle's `--userdir` stays 1-4 MB.
  - JDK: both servers need JDK 21 or newer to run (jdtls 1.63 and the NetBeans server both started on 25). The project JDK is a separate setting: jdtls takes `java.configuration.runtimes` (name `JavaSE-25`, path); Oracle logged "Project runtime JDK unset, defaults to NBLS JDK".
  - First run downloads the Maven plugins and dependencies into `~/.m2` (jdtls 63 s on log4j, 13 s afterwards). Gradle was not tested.
  - jdtls writes `.project`, `.classpath`, `.settings/` and `target/` into the repo and into every module; groot must tell the user or the repo needs them ignored. (log4j's own `.gitignore` hides them.)
- **Provider-interface checks** (asked after review; all measured here).
  - **1. Readiness between import phases:** no for jdtls (above), yes for Oracle (above).
  - **2. Warm-up against the caps:** jdtls `ServiceReady` 12-13.5 s cold, 1.6 s warm, 63 s on the very first run with downloads. That is inside groot's 30 s init timeout (`initialize` itself answers in 1.3 s) but the 15 s readiness cap is too short for the first-ever run; the cap does not hurt answers (requests queue). Oracle: 69 s cold, 5 s warm, and answers are incomplete anyway.
  - **3. `-data`:** see Needs. It is the speed-up (13 s to 2-3 s).
  - **4. File watching:** jdtls sends `client/registerCapability` with `workspace/didChangeWatchedFiles` (10 watchers on the fixture, 51 on log4j). groot answers it with null and sends no events. Result: **stale**. A new file created on disk was not found by references (3 files, then 3) or workspace symbol (0); after `workspace/didChangeWatchedFiles` it was (4, and 1). So the jdtls provider must forward disk events (like tsgo). Oracle registers no watchers and picked up the new file by itself (3 to 4).
  - **5. Server requests:** during rename, 0 for both. Across the session jdtls sent only `window/workDoneProgress/create`, `client/registerCapability` and `workspace/configuration`; Oracle only `workspace/configuration` and `workDoneProgress/create`. No `workspace/applyEdit` in these runs. Code actions: jdtls returned quick fixes and organize-imports with ready edits (no command round trip); Oracle's returned actions without edits and `nbls.generate.code` commands that failed (not needed for the current tools).
  - **6. `jdt://`:** with the default client jdtls answers **empty** for `definition` of a JDK class. With `extendedClientCapabilities.classFileContentsSupport: true` it returns a `jdt://contents/...` URI, and the custom request `java/classFileContents` returns the full decompiled or source text (143 k chars for `Math`). So a snippet is possible with one extra request and a client option. Oracle returns a `jar:file:<archive>!/java.base/...` URI; the entry can be read directly from the zip (143 k chars); `java/classFileContents` is not supported by it.
  - **7. Rename of a public class:** jdtls adds a file rename (`kind: "rename"` in `documentChanges`, e.g. `Base.java` to `Root.java`) only when the client declares `workspace.workspaceEdit.resourceOperations`. Without it the text edits come alone and the file keeps its old name, which does not compile for a public class. Oracle always includes the rename. groot's rename applies text edits only, so the provider needs resource-operation support.
  - **8. Root:** jdtls rooted at the Maven folder works (first answer 1-3 s). Rooted at a parent that holds two Maven projects (no pom at the parent) it imported both: both answered, the second in 26 ms. Rooted at a folder below the pom (`src/main/java`) jdtls found no project and answered nothing for 90 s. Oracle worked in all three cases. So the root must be the nearest folder with `pom.xml`, `build.gradle` or `settings.gradle`, or a parent of several.
  - **9. Opening dependents first:** not needed for jdtls. Opening one file per referencing module (9 files) changed nothing: 55 files before and after, and the first answer without them was already complete. It does not help Oracle either (0 before, 0 after).
- **Proposed rule for `java-provider`** (proposal, not decided; the user decides):
  - Default engine: **jdtls**. Oracle's server is not offered in the first version: its cross-module answers are incomplete and its readiness signal is late.
  - Scope: Maven and Gradle roots (the nearest build file up from the file asked about), JDK 21+ to run the server (found through `JAVA_HOME` or `GROOT_JAVA_HOME`), not bundled, found on PATH or `GROOT_JDTLS_PATH`, with an install hint (`brew install jdtls`).
  - `-data` under the cache folder, keyed by the root hash. Ready = `language/status` `ServiceReady`, then 500 ms of quiet; the first call after start waits for it (bounded to 30 s, see the D3 rule decided on 2026-11-30; this replaces the 60 s idea) and says so in its text if still importing.
  - Provider must: forward file-change events to jdtls, declare `resourceOperations` and apply file renames, declare `classFileContentsSupport` and fetch `java/classFileContents` for library definitions, skip the "open dependents" step, and say which `.project`/`.classpath` files it creates.
  - Open questions for the user: the private repo run (the anonymous numbers) and whether Oracle should be re-measured on a repo whose modules are built. Gradle and the first-run time: see S7b below, and the first-call rule in D3.
- **C9 and C2.** No change to C2, C6, C8, §1, A4 or A5. The 2 GB of jdtls RSS (one server per root) supports keeping the daemon in v0.5.

### Spike S7b. jdtls on a Gradle repo (2026-11-30): works, same rule as Maven

- **Setup.** Same machine, jdtls 1.63.0 and JDK (`openjdk@25` through `JAVA_HOME`) as S7. Repo: mockito/mockito tag `v5.25.0`, commit `32938e6e79f1a650fff2ffe099a10b2c5cd7aee8`. Why: Kotlin DSL, 24 Gradle projects (27 Eclipse projects with the root and `build-logic`), 479 main Java files, and it built on JDK 25 with no toolchain download. Gradle 9.8.2 from the wrapper. Symbols: interface `MockMaker` (4 subprojects use it) and class `Mockito` (10 subprojects). Scripts: `spikes/s7-java.ts` (new `S7_LISTS=1` option that keeps the file lists), `spikes/s7b-classify.ts`; raw results `spikes/results/s7b-*.json`. Method as S7: 3 cold runs (new `-data` each time, warm `~/.gradle`), 1 warm run on the kept folder, and 1 first run with no `~/.gradle` at all.
- **First run** (empty `~/.gradle`: Gradle distribution plus dependencies): `ServiceReady` at 129 s, first correct answer at 130.6 s. Maven on log4j was 63 s, so Gradle is about twice as slow the first time. RSS 2.6 GB.
- **Cold and warm start** (spawn to first correct definition):
  - Cold, warm caches: `ServiceReady` 4.5-4.8 s, first answer 6.3 s (3 runs, 6.25-6.28 s). `initialize` answers in 1.3 s.
  - Warm (kept `-data`): `ServiceReady` 1.8 s, first answer 3.3 s.
  - The shipped 500 ms quiet rule again fired late (16.3 s, the 15 s cap): `ServiceReady` is the signal to use, as in S7.
- **RSS** (process tree): cold 2234 MB after the first answer and 2124 MB after all queries; warm 1109 and 1180 MB. The process tree was gone 3 s after `shutdown` in 5/5 runs. The `-data` folder is 407 MB.
- **Import.** All 27 projects were imported (every subproject, `build-logic` and its `conventions`). 0 push diagnostics errors. One import error in the log, in each run: jdtls's own annotation-processor init script fails on `:mockito-core:annotationProcessor` with "Resolution ... was attempted without an exclusive lock" (Gradle 9.8; message "Could not fetch model of type 'Map'"). The import still finishes, and answers are complete; only the annotation-processor classpath is missing. `language/status` showed no error type (`Starting`, `ProjectStatus`, `Started`, `ServiceReady`). The first run has the same cause. No JDK was downloaded (`~/.gradle/jdks` does not exist).
- **References** (3 cold runs and the warm run gave the same counts; truth = every file with the word from `rg -lw`, tests included; a miss is "prose" when every hit in the file is a comment, import or string):
  - Interface `MockMaker`: 36 of 46 files; 1 of 4 subprojects with the word is covered (`mockito-core`). 9 of the 10 missing files are prose; 1 is real (a test in `extensions-tests`). So 1 of the 3 missing subprojects is a real miss; the other 2 have only prose hits. Rename `dryRun`: 37 edits in 37 files, 1 subproject.
  - Class `Mockito`: 363 of 1014 files; 13 of 17 subprojects with the word are covered. 649 of the 651 missing files are prose (`Mockito` appears in Javadoc, imports and strings in most test files); 2 are real (tests in `junit-jupiter-parallel-tests`). Rename: 364 edits in 364 files, 13 subprojects.
  - Test source sets are imported: 305 of the 363 `Mockito` hits are in test folders, across the integration-test subprojects.
  - Rename took 0.2-0.5 s, references 1-8 s.
- **Files written into the repo** (all hidden by mockito's own `.gitignore`; `git status` stayed clean): `.project` and `.settings/` in 27 folders, `.classpath` and `bin/` in 22, `.gradle/` in 18 folders, `build/` in 3 (`build-logic` and the root). The Gradle files come from jdtls running Gradle for the import, not from jdtls itself.
- **Does Gradle change the S7 rule?** No. It makes the first-run case more important: 130 s, not 63 s. The 30 s bounded wait with a "repeat in 30 s" answer (D3) fits both. Add `.gradle/` and `build/` to the list of files groot must tell the user about. A project with a Gradle model error (annotation processors on Gradle 9.8) still answers, so groot should not treat a logged import error as "not ready".

## C4. Contract changes to v0.1 tools

> **Replaced by `mcp-sync` (2026-12-04)** as A2: the shapes stay, the hints are flags (`+3 more → --offset 20 · --snippets for source lines`), and the schema budget below became 250 tokens for the whole `tools/list` (two tools).

- **`lsp_references`:** `snippets` is auto (C2): on for 10 refs or fewer in total. The compact form puts one file per line:

  ````
  parseConfig: 23 refs in 7 files (showing 1-20)
  src/cli.ts  12:9 48:3
  src/server/boot.ts  7:10
  …
  +3 more → offset=20 · snippets=true for source lines
  ````

- **`lsp_diagnostics`:** files with errors or warnings always come first, so clean files never crowd them out. Clean files go into one last line. Up to 5 clean files are named (`clean: src/index.ts, src/other.ts`). Above 5, the line is only a count (`clean: 14 files`).
  - Noisy files: errors are listed in full and first (the 50-per-file cap stays). At most 10 warnings per file are listed; the rest become one count line, e.g. `+138 more warnings`. `severity` keeps its v0.1 meaning. This count line, and the 50-cap lines (`+N more errors`, `+N more info and hints`), are the cuts with no "how to get more" hint (exceptions to the A2 output rule). No new arguments; `files` stays explicit.
- **`lsp_definition`:** new optional `kind`: `definition` (default) | `type` | `implementation`. For `implementation`, open dependents first, like references.
- **Tool descriptions:** shorter. All tool schemas together stay at or under 1,800 tokens (o200k proxy). Since `mcp-sync`: the `tools/list` result of the two tools stays at or under 250 tokens.

## C5. New tools (target shapes; golden tests lock them)

> **Replaced by `mcp-sync` (2026-12-04)** as A2: these are now the commands `outline`, `brief` and `symbols`; the shapes stay, the hints are flags.

````
# outline {file, depth? = 2}
src/config/parse.ts — 6 symbols
  12  interface ParseOptions
  20  type Config
  42  function parseConfig
  80  class ConfigError
    82  constructor
    90  method format

# symbol_brief {common input}
parseConfig — function, src/config/parse.ts:42:17
  function parseConfig(raw: string, opts?: ParseOptions): Config
  Parses raw config text. Throws ConfigError on invalid input.
23 refs in 7 files · callers: src/cli.ts:12 main, src/server/boot.ts:31 boot (+3)

# lsp_workspace_symbol {query, limit? = 20}
parseConfig  function  src/config/parse.ts:42
ParseOptions  interface  src/config/parse.ts:12

# groot_status {}
groot-mcp 0.2.0 · pid 4121 · node 24
ts  /repo  typescript-language-server · TS 6.0.3 (workspace) · ready · 1.2 GB · 14 open · idle 2m
````

- `symbol_brief` uses call hierarchy for callers and falls back to references.
- `lsp_workspace_symbol`: tsserver only searches loaded projects (S2). Open one file per project first, with a cap, and say so when the cap is hit.

## C6. Non-goals for v0.2

- No daemon, no CLI, no second bin, no `skill install` subcommand.
- The TS 7 engine is the bounded `tsgo-engine` item (C8): default only for `typescript@>=7` workspaces. TS 6 workspaces keep ts-ls as the default.
- No code actions, file rename or diagnostics delta (v0.3).
- No Go or Rust, no polyglot auto-detect (v0.3). No tree-sitter. No config file; new env vars only for the Python engine (`GROOT_PY_ENGINE`, `GROOT_PY_SERVER_PATH`).

## C7. Exit criteria

- All A6 criteria still hold, on Bun and Node.
- Token benchmark re-run and extended with: `outline` vs Read of the whole file, `symbol_brief` vs definition + hover + references, references with auto snippets on a large list, and Python tasks. Overall ratio at least 1.8x. It is re-checked at `release-v0-2`, once `outline` and `symbol_brief` are in, and measured like for like: reference tasks are also counted in the v0.1 form with snippets, so positions instead of lines do not inflate the ratio. Small-fixture diagnostics (task 4) is no worse than v0.1 (0.54x), and a new noisier small-fixture diagnostics task reaches at least 1.0x. Each new tool beats its baseline.
- All tool schemas together are at or under 1,800 tokens.
- tsgo: all TS tools pass on a TS 7 fixture with the `tsgo` engine, and fall back to ts-ls when tsgo cannot start.
- Python: the `lsp_*` tools and `outline` pass on a Python fixture, with golden tests. No language names in tool or core code.
- Warm p50 under 300 ms for every new tool.
- The user runs a real-world smoke test on one TS repo and one Python repo.
- S4 and S5 results are written here, and the daemon gate in Part B is updated with the data.

### C7 results (v0.2.0, `release-v0-2`)

Run on 2026-11-29: macOS arm64, Apple M3 Pro, Bun 1.4.4, Node 24.18.1, tokenizer `gpt-tokenizer` o200k_base (a proxy). Raw: `bench/results/tokens.json`, `bench/results/latency.json`.

- **All A6 criteria on Bun and Node:** met.
  - `bun run verify`: 529 tests pass on Bun. The e2e test and the lifecycle harness pass with `GROOT_E2E_RUNTIMES=node` (stdout purity included).
  - `bench/smoke-install.sh`: the packed tarball starts through `npx` and `bunx` with an empty HOME and empty caches, reports `groot-mcp 0.2.0`, lists 9 tools and answers a definition call. It runs in CI on Linux (Node 22 and 24) too.
  - Warm p50 is 1-33 ms (below, "Warm p50").
- **Token benchmark, overall ratio at least 1.8x:** met on all 26 tasks, also like for like; the tasks 1-11 slice like for like is below 1.8x and is pending the user (see below). The 26 tasks cost 7022 tokens with groot against 49155 for the baselines. With the 1116-token schema paid once: 8138 vs 49155 (6.0x). Counted like for like (the reference tasks 3, 8, 9, 20, 21 in the v0.1 form, snippets on; outputs only, since v0.1 calls had no `snippets` argument): 11852 vs 49155 (4.1x).
  - Tasks 1-11 (the v0.1-style set, the narrow slice): 3286 vs 5943 with the schema (1.81x; the 1.8x limit is 3301 tokens, so the margin is 15 tokens, 0.5%). The schemas were trimmed to get there: 1236 to 1116 tokens, descriptions only (shared position arguments, paging and severity texts, tool summaries). The review kept the meaning of `file` (workspace-relative), `symbol` (±3 lines) and `groot_status` (open files). No task or baseline changed. In the v0.1 form of the reference tasks this slice is 4695 vs 5943 with the schema (1.27x) and 3579 vs 5943 without it (1.66x, v0.1 did not count the schema). **This slice is below 1.8x like for like (1.27x).** I read "overall" as all 26 tasks, so I record the criterion as met on that measure (4.1x like for like). This reading is mine, not the user's: whether the narrow slice must also reach 1.8x like for like is pending the user. In this slice the extra tokens of the v0.1 form are all in tasks 8 (+910, back to its v0.1 size of 1547) and 9 (+499, v0.1: 665); over all 26 tasks also in task 21 (+2305). Tasks 3 and 20 have 10 refs or fewer, so they already show lines. In those tasks the baseline `rg` returns lines and groot returns only positions.
  - Task 4 (small-fixture diagnostics): 0.56x, no worse than v0.1 (0.54x): met. Task 11 (noisier diagnostics): 1.03x: met.
- **Each new tool beats its baseline:** met, with one expected exception accepted by the user (2026-11-29). `outline` wins on 4 of 4 tasks (10.4x to 19.9x), `symbol_brief` on 3 of 3 (2.8x to 4.2x). `lsp_workspace_symbol` loses to one declaration `rg` on hono: task 16 0.52x, task 17 1.01x (task 25 on click wins, 1.39x). I did not change the tasks or the baseline. Reasons to keep the tool anyway: it needs no regex and no guess of the declaration keyword, it has no tree walk, it gives the exact kind, it finds cross-package symbols with no open file, and it covers class members and re-exported names that the `rg` regex misses. The criterion text is unchanged. **User decision (2026-11-29):** the `lsp_workspace_symbol` loss is expected, not a gap. The tool is more precise, and in this exact scenario one `rg` line already gives the name, kind and place, so no tool can beat it on tokens.
- **All tool schemas at or under 1,800 tokens:** met. 1116 tokens (nine tools), checked by `test/mcp/schema-budget.test.ts` and by the benchmark.
- **tsgo:** met. `test/tools/tsgo.test.ts` and `test/providers/ts.test.ts` run the TS tools on a TS 7 workspace with the `tsgo` engine, and a broken tsgo binary falls back to ts-ls with one log line. The e2e check on Node passes. Linux CI for tsgo is the v0.3 gate (S4).
- **Python:** met. `test/tools/python.test.ts` (goldens) and `test/providers/py.test.ts` run `lsp_*` and `outline` on `test/fixtures/python` with basedpyright; CI runs them. The architecture test keeps language names out of tool and core code.
- **Warm p50 under 300 ms for every new tool:** met. `bun bench/latency.ts 30` on click: `outline` 2 ms, `symbol_brief` 5 ms, `lsp_workspace_symbol` 5 ms, `lsp_definition` with `kind` 4 ms (p95 at most 8 ms). On hono, `lsp_workspace_symbol` costs 10-20 ms after the first call, which loads one file per project (about 3.7 s for 16 projects, see BENCHMARKS.md). Older tools: p50 1-33 ms (hono rename dry run 33 ms, references 24 ms). Worst p95 132 ms (diagnostics on the single fixture). Single outliers up to 567 ms (the first call after a rename or references on a fresh project state).
- **S4 and S5 results written in C3, and the Part B daemon gate updated:** met. S4 and S5 are in C3. The gate in Part B now has the data: S4 shows tsgo does not halve RSS on both repos, S5 shows no same-root duplicates, so the C2 trigger (both must hold) is not met and the daemon stays in v0.5. The week of S5 sampling was dropped in C3 (PR #1): with the user's workflow (one session per repo or per worktree) same-root duplicates cannot happen. Nothing to run.
- **The user runs a real-world smoke test on one TS repo and one Python repo:** pending the user. Short steps:
  1. `bun run build` here, then in a TS repo: `claude mcp add groot -- node <path to this checkout>/dist/cli.js`. In a Python repo: `pip install basedpyright` into its venv first, and add the same MCP server.
  2. Ask the agent to: find a symbol by name (`lsp_workspace_symbol`), `outline` a large file, `symbol_brief` on a class, `lsp_references` on it, `lsp_definition` with `kind: implementation`, a `lsp_rename` with `dryRun`, and `lsp_diagnostics` after an edit. Then call `groot_status`.
  3. Check: no wrong or missing answers against `rg`; first call under about 10 s; the guide is used instead of grep.
  4. On the TS repo, try both a TS 6 and (if available) a TS 7 workspace.
  5. Note what the agent got wrong or avoided.
- **Open points from the `python-provider` ship (closed on 2026-12-03, see D7 item 1):**
  - C2 says the Python server is found in the venv (`.venv/bin`, `venv/bin`), then PATH. The code also looks in `node_modules/.bin` (npm `basedpyright`), which the README documents. Keep it, or remove it to match C2?
  - A Python repo with no marker file (`pyproject.toml`, `pyrightconfig.json`, `setup.py`) but with a `package.json` is skipped by the project warm-up of `lsp_workspace_symbol`. Add a rule, or accept it?
- **Packaging:** version 0.2.0 in `package.json` (the server reports it in `initialize`); no `CHANGELOG` file exists (the README and this section are the notes). `npm publish`, a git tag and a GitHub release are not done: they are the user's step.

## C8. Build order

Rules: the same as A8.

1. `token-tweaks` (needs: —) — C4 changes to references, diagnostics and tool descriptions; benchmark re-run. Done when: golden tests lock the new shapes (including a diagnostics call with more than 5 clean files, and a file with more than 10 warnings), small-fixture diagnostics (task 4) is no worse than v0.1 (0.54x) and BENCHMARKS.md explains why (the one-line `tsc` output and the cost of the groot call make 1.0x impossible there), a new noisier small-fixture diagnostics task (many old warnings or hints, and more than 5 clean files) reaches at least 1.0x, and the large hono references task uses fewer tokens than in v0.1.
2. `groot-status` (needs: —) — the `groot_status` tool and the S5 script. Done when: status shows each server's root, engine, TS version and source, readiness, RSS, open documents and idle time, and the script lists groot processes per root with RSS. Then S5 runs during normal work.
3. `tsgo-spike` (needs: —) — spike S4. Scripts in `spikes/`. Done when: the results are in C3. Moving the engine into v0.2 goes to the user.
4. `agent-guide` (needs: token-tweaks) — server `instructions` (a routing guide, at most 250 tokens: when to use groot instead of grep or Read, how to address symbols, how to page, when to skip snippets), the same text as an MCP prompt and resource, and `SKILL.md` in the package with README install steps. Done when: a client sees the instructions on `initialize`, the prompt and resource are listed, and `npm pack` includes `SKILL.md`. Each later tool item adds its line to the guide.
5. `tsgo-engine` (needs: tsgo-spike) — a third TS `Engine`, `tsgo` (`tsc --lsp --stdio` from the workspace TypeScript 7), per the S4 result in C3: the default when the workspace has `typescript@>=7` (this replaces the v0.1 rule "use the bundled TS 6 and warn"), opt-in for TS 6 workspaces with `GROOT_TS_ENGINE=tsgo`, readiness = the first pull-diagnostics answer for the opened file (an engine readiness strategy, no change to the A5 rule for other engines), dependents still opened before references and rename, and a fallback to ts-ls when tsgo cannot start. No bundled TS 7. Done when: the TS tools pass on a TS 7 fixture with tsgo on Bun and Node, `groot_status` shows the engine, and a broken tsgo binary falls back to ts-ls with one log line.
6. `outline` (needs: token-tweaks) — the `outline` tool. Done when: golden tests pass on both fixtures, and its benchmark task beats Read of the whole file.
7. `definition-kinds` (needs: token-tweaks) — `kind` on `lsp_definition`. Done when: golden tests pass for each kind, including an interface with implementations in two packages.
8. `symbol-brief` (needs: token-tweaks) — the `symbol_brief` tool. Done when: golden tests pass, and its benchmark task beats definition + hover + references.
9. `workspace-symbol` (needs: token-tweaks) — `lsp_workspace_symbol` with project warm-up. Done when: it finds a symbol in a monorepo package that has no open files.
10. `python-provider` (needs: outline, definition-kinds, symbol-brief, workspace-symbol) — the second `LanguageProvider` (basedpyright or pyright; a short check picks the default). Done when: the C7 Python criteria hold, and CI runs the Python fixture.
11. `release-v0-2` (needs: all above) — the C7 exit criteria, README, version 0.2.0. Done when: C7 holds. Publishing to npm is the user's step.

## C9. Post-v0.2: Java (done: spike; provider moved to D3)

- `java-spike` (S7) is done. The results are in C3, and the user chose jdtls on 2026-11-30.
- `java-provider` moved to D3 (item 4), after the `server-handle-split` item.


---

# PART D — v0.2.1 (done) and v0.3 (locked)

> **Status.** v0.2.1 is done (2026-11-30): bug fixes, no scope change, version 0.2.1. v0.3 was locked by the user on 2026-11-30. Part A rules still apply unless this part changes them.

## D1. Inputs

- An outside analysis of groot was run on another repo. The user says its cost numbers are biased: that repo had a lot of recent Java backend work. So the TS/Java shares and the "0-1% saving" do not hold for a JS project. Those numbers are not evidence.
- The code defects in D2 were checked in `src/` on 2026-11-29.
- The user's own setup is strong (`rg`, `fd`, and a CLAUDE.md that tells agents to use them). So savings measured there are a lower bound. Most users have plain grep, find and Read.

## D2. v0.2.1 — trust fixes (done)

Rules: the same as A8. Each item is a `fix-<name>` branch and PR, ideally before the first npm publish.

1. `rename-cancel-safe` (needs: —) — tool-core races "cancelled" against a rename that keeps writing files. Make the disk write non-cancellable, and report what was written. Done when: a cancel during a rename never stops the writes half-way, and the answer lists the files written.
2. `request-timeout` (needs: —) — there is no timeout for a single LSP request (only init, shutdown and diagnostics have one). A hung server hangs the tool call. Add a per-request timeout. Done when: a request to a hung server ends with a clear timeout error.
3. `crash-reset` (needs: —) — `restarts` in server-handle is never reset, so two crashes in one session kill the server for good. Reset it after a healthy period. The registry replaces a failed handle. Done when: a server that crashed, then ran healthy, can restart again, and a failed handle is replaced on the next call.
4. `nested-typescript` (needs: —) — the workspace TypeScript is looked up only at `<root>/node_modules/typescript`. Look it up from the file's folder up to the root. Keep one TS server per root. Done when: a fixture with TypeScript only in a nested package uses that TypeScript.
5. `test-project-coverage` (needs: —) — references can miss test files when `tsconfig.json` does not reference `tsconfig.test.json` (one opened test file becomes an inferred project). Fix the grouping. Add a "not searched: <file> — N mentions" note. Make a real rename refuse or warn when such files exist. Add fixtures for a separate test tsconfig, a nested TS install and a worktree file. Done when: on the separate-test-tsconfig fixture, references include the test file or name it as not searched.

For all five: each fix has a test that fails before it, and `bun run verify` and CI pass.

## D3. v0.3 — build order (locked)

Build order. `needs` shows the dependencies. The user confirmed this order on 2026-11-30. Rules: the same as A8.

1. `bench-v2` (done; needs: —) — the benchmark also counts requests per task, and checks completeness against `rg -w`. It comes before any round-trip work.
2. `fix-missed-refs` (done; needs: bench-v2) — the first `bench-v2` run found real uses that references and rename miss with no `not searched` note. They are the `known-miss` entries in `bench/completeness-notes.json`. Added after `bench-v2` by the user's decision on 2026-11-30.
   - **Python (tasks 20 and 21, click):** 4 test files that use `ClickException` and 14 that use `Context` (all in `tests/`, 2 of them in `tests/typing/`). Where: the settings that the Python engine sends (`src/providers/py/engines.ts`), and the Python provider. Likely causes, both checked on a copy of click: (a) groot sends an `analysis` section without `autoSearchPaths`, and basedpyright then turns it off, so `src` is not an import root and `import click` in `tests/` does not resolve (with `extraPaths = ["src"]` the 2 `tests/typing` files are found); (b) click's `[tool.pyright] include = ["src", "tests/typing"]` keeps `tests/*.py` out of the program (with `extraPaths` and no `include`, all 18 files are found). Fix (a) by sending `autoSearchPaths: true`. For (b), files outside the config's `include` that use the name must be searched (opened, bounded like the TS isolated files) or named as `not searched`.
   - **TypeScript (tasks 27 and 28, test layouts):** `scripts/check.mjs`. Where: `projectKey` in the TS provider and the dependents step (`src/core/dependents.ts`). Cause: files are grouped by `package.json` only, so a root `e2e/` folder with its own `tsconfig.json` and the root `scripts/` share one group, and the step opens one file per group (`e2e/total.e2e.ts`); the script is neither opened nor named. Fix: a folder with its own `tsconfig.json` is a group of its own, and a file that no config owns is opened or named.
   - Done when: `bun bench/tokens.ts` exits 0 on the pinned clones with every `known-miss` entry removed from `bench/completeness-notes.json` (the files are `found` or `named`); each cause has a test that fails before the fix; tasks 1-26 tokens stay equal, or each change is explained.
   - Built (2026-11-30) as the minimal version the user chose: Python sends `autoSearchPaths: true`; Python files the server does not load (outside `include`, matched by `exclude`, or under a dot folder) and TS files that no config owns are isolated and opened like the v0.2.1 test files (bounded, `not searched` past the cap); TS groups split at `package.json`, `tsconfig.json` and `jsconfig.json`. No named-only category, no git listing, no change to the walk. Known limits: plain JS repos with no config (fixed later by `fix-plain-js-scope`, see D9 item 3), and committed vendored code (see `docs/BENCHMARKS.md`).
3. `server-handle-split` (done; needs: —) — split `server-handle.ts` (about 800 lines) into supervisor, diagnostics and readiness. It comes before Java, because Java touches all three.
4. `java-provider` (done 2026-12-02, PR #30; needs: server-handle-split; S7 in C3) — a third `LanguageProvider`. Engine: jdtls (the user's choice, 2026-11-30, as S7 recommends). Use the S7 rule from C3:
   - Maven or Gradle root, JDK 21+ (jdtls 1.63 needs JDK 25, found at ship).
   - Not bundled, like Python: found on PATH or through an env var, with an install hint.
   - `-data` in a cache keyed by root.
   - Ready on `ServiceReady`.
   - Forward file events.
   - Declare resource operations and class-file contents support.
   - First-call wait (the user decided on 2026-11-30): the first call waits for readiness for up to 30 s. This is a provider setting. If the server is still importing, groot returns a normal answer, not an error. The answer says the import is running (the first run downloads dependencies and takes about 1-2 min) and asks the agent to repeat the call in 30 s. The import continues in the background. A repeated call waits up to 30 s again, and `lsp_status` shows the root as importing.
   - Lazy start stays: nothing starts at MCP init (A5).
   - Gradle works (S7b, mockito): same rule, no change. The first run took 130 s, so the repeat-the-call answer is expected there. Note that jdtls writes `.gradle/`, `build/`, `bin/` and the Eclipse files into the repo too.
   - Completeness: S7b found 3 real reference misses (1 for `MockMaker` in `mockito-extensions/extensions-tests`, 2 for `Mockito` in the `mockito-integration-tests` JPMS module test projects). The cause was not checked. Done when: `bench-v2` has a mockito completeness task, and these files are `found` or `named`, or have a checked cause recorded as `known-miss`.
   - Built (2026-12-02): provider `java` with the engine `jdtls`; ready exactly at `ServiceReady` (checked on mockito); the importing answer, with a 5-minute import ceiling (the product owner's amendment); disk changes sent before each call (a call within 2 s of the last scan reuses it: one scan of a large tree costs about 100 ms); class renames move the file; library definitions show a short label and the source line. Bench tasks 31-32 on mockito: the 2 `Mockito` misses are `found`, and the `MockMaker` one is a block comment (`not-a-ref`). See `docs/BENCHMARKS.md`.
5. `server-budget` (needs: server-handle-split) — a server cap with LRU eviction and an RSS budget (moved earlier from the v0.6 idea, because worktree flows start many servers), and readiness levels per tool (none / file / project). The scan cache per server was cut on data: one walk costs at most 40 ms on the largest repo measured (typescript-eslint), and a cache across calls could miss new files.
   - Built (2026-12-02): at each new server start, groot stops least-recently-used servers (idle 2+ minutes, no call in flight, not importing) while there are more than `GROOT_MAX_SERVERS` (default 8) or their process-tree RSS is above `GROOT_MEMORY_MB` (default a quarter of the machine's memory); soft limits, `0` = off, count only on Windows. `groot_status` lists the last 5 stops with the reason. `outline` is the only `file`-level tool: the first `outline` of a new file on a warm server went from about 510 ms to 2-36 ms (ts-ls on hono, basedpyright on click), with identical output. Measured server sizes: ts-ls 0.8-1.26 GB, tsgo 0.11-0.23 GB, basedpyright 0.36-0.38 GB, jdtls 0.68-3.16 GB.
6. `one-call-answers` (needs: bench-v2) — options that save round trips:
   - `body` on `lsp_definition` and `symbol_brief` (capped).
   - `context: N` and the enclosing function per reference.
   - Multi-file outline with end lines.
   - A bigger default page.
   - Name-only addressing (it is ambiguous when names repeat).
   - Measure each with `bench-v2`, and watch schema tokens.
   - Built (2026-12-02), decided by the product owner (the user delegated product decisions): kept `body` on `lsp_definition` and `symbol_brief` (an option; the source of the largest symbol among the targets, 60-line cap, then the lines to Read), the enclosing function per reference by default (compact runs `31:36 · basePath 271:24`, `in main:` with snippets, `uses:` names in `symbol_brief`; a repeated name is qualified, `Context.invoke`), and a default page of 100. Cut: `context: N`, multi-file outline, end lines in outline, name lookup with no file. Split out: name addressing within a file (no `line`) to the later change `name-addressing`, because it changes the §1 "Symbol addressing" row; waiting for the user (product owner recommends yes). Bench: tasks 33-35 one call and one turn instead of two (416/206/160 tokens against 612/256/219 for today's groot path and 987/1542/385 for `rg` + Read); tasks 1-26 groot requests 34 → 27; task 8 637 → 576 tokens (1 page), task 21 1443 → 2003 (names, worst case); schema 1116 → 1161, guide 235 → 249 tokens; tasks 1-11 with the schema 1.80x (limit 1.8x, margin 6 tokens). Files opened for symbols are closed again after the answer. See `docs/BENCHMARKS.md`.
7. `ab-test` (needs: bench-v2, one-call-answers) — a real A/B test on 5-10 tasks, including a real JS/TS project, with two baselines:
   - **rich**: a setup like the user's (`rg`, `fd`, tool guidance). This is groot's hardest case.
   - **plain**: default tools, no guidance. This is what most users have.
   - Report both. Never mix them.
   - Built (2026-12-02): the harness in `bench/ab/` (4 arms, isolation checked by a zero-cost probe and on every run's start event, budget ledger and cap, dry run), 8 tasks with automatic checks and a self-test, and the pilot (2 hono tasks × 4 arms × 1 repeat on `sonnet`: 8 of 8 pass, $0.49). The full run (2026-12-02, 160 runs on `sonnet`, $10.31 API-equivalent with the re-run of the 30 click groot cells after a harness fix) passed 153 of 160; the agents used groot only for renames, and groot saved no requests, tokens or $ on these tasks. See `docs/BENCHMARKS.md`.

## D4. Open decisions for the user

- The §1 positioning and KPI change. **Decided by the user on 2026-12-02:** safe refactors and precise answers first, tokens second (§1 updated; "complete" is not claimed, because the Python rename was incomplete). The next steps are in D5.
  - `ab-test` data (full run, 2026-12-02; details in `docs/BENCHMARKS.md`, "Full run"). Input for this decision, not a decision. Each baseline on its own; 5 repeats per cell, so 1 turn or less than about 15% is noise:
    - The 30 click cells of the groot arms were re-run on 2026-12-02 after a harness fix (groot had no Python server in the first pass); the numbers below include the re-run.
    - Plain: 37/40 pass with and without groot; $2.16 vs $2.13, 230 vs 217 turns, 4.10M vs 4.02M tokens (groot vs no groot, all 8 tasks).
    - Rich: 40/40 with groot vs 39/40 without; $2.09 vs $1.90, 193 vs 183 turns, 3.43M vs 3.26M tokens. On the TS tasks only: 25/25 vs 24/25, $1.18 vs $1.09, 112 vs 114 turns, 1.88M vs 1.91M tokens.
    - Find and explain tasks: the agents never called groot (0 of 50 runs with find, explain or fix tasks), so groot changed nothing but its fixed cost (about 300 tokens per request; $ -4% to +13% per task median).
    - Python rename (`click-rename`, server working): groot was used in 10 of 10 runs, but turns went up (plain 11 vs 14, rich 7 vs 10). `lsp_rename` cannot reach 4 untyped `ctx.invoke` callers in tests, so the text search and `sed` work stayed, and `ToolSearch` plus 1-2 rename calls came on top.
    - Refactors: 20 of 30 groot-arm rename runs called `lsp_rename`. On TS it was right the first time and the groot arms had 0 rename fails in 30 runs vs 2 in 30 without (both `hono-rename`: `sed \b` does nothing on macOS). Turns did not drop on TS: the `ToolSearch` to load the tool and a follow-up edit for comments and test titles cancel the saved retry.
    - What it says about the KPI: no evidence for "fewer requests" or "fewer tokens" on tasks of this size with `sonnet`. The one gain seen is safe renames on TS; on Python the rename was incomplete and cost extra calls. "Complete answers" was not tested, because the agent did not choose `lsp_references`: tool adoption, not answer quality, was the limit.
  - Improvement ideas from the transcripts (proposals only, not built; each needs its own change):
    - Guide: name the callers case as a trigger, for example "Who calls X, or where is X used: one `lsp_references` call gives every use with its enclosing function; grep needs extra reads for the names and can drop lines." In the two callers tasks every agent used `grep` or `rg`, then 1-3 more `awk`/`sed` calls to find the enclosing names.
    - Guide: drop or soften "On tiny repos rg and tsc are fine". hono and click are not tiny, but the agents acted as if text search was enough; the line may give them a reason to skip groot.
    - Guide: the `lsp_references` line talks about paging and snippets, not about when to use it. The agents loaded tools with `ToolSearch` `select:<name>`, so before the call they see only the tool names and the guide: the guide must carry the trigger, not the tool description.
    - `lsp_rename` output: list the text mentions it did not change (comments, doc examples, test titles, and on Python `.name(` calls on untyped values), like the `not searched` lines. 7 of 8 hono rename runs searched for them by hand after the rename, and every click run searched for the 4 untyped `ctx.invoke` callers.
    - `lsp_rename` on a common name: in 2 click runs the safety check refused the first call because 8 test files mention `invoke` (mostly `runner.invoke`) and were not loaded yet; the `not searched` list of the dry run named the same files. Both cost a call and did not point to the real misses.
    - Bench: add tasks where text search returns many false hits (common names, overloads across packages) to test groot's target case (§1 "Target").
- The `java-provider` open questions from S7 and S7b in C3 (decided by the product owner on 2026-12-02): the private repo run (anonymous numbers) is not needed for this item and can be run later; Oracle's server is not measured again (jdtls is locked).

Decided on 2026-11-30: version 0.2.1 for the first npm publish; the D3 order as written; jdtls as the Java engine. Changed on 2026-12-02 (the user asked to publish after D3): the first npm publish is 0.3.0, because main has all of D3.
- Done (0.13.x): lint and format moved from Biome to `bun lint` and `bun fmt` (Bun 1.5). The architecture rules (`no-restricted-imports` for `node:*`, `no-restricted-globals` for `Bun`/`process`, `no-console`, `import/no-nodejs-modules`, with the same per-folder overrides) live in `bunfig.toml`. The reformat commit is in `.git-blame-ignore-revs`.
- The pending points from the C7 results section (see "C7 results (v0.2.0, `release-v0-2`)"). They are not repeated here.

## D5. v0.4 — adoption and proof (planned 2026-12-02)

Why: the `ab-test` full run (D4, `docs/BENCHMARKS.md` "Full run") showed that agents rarely call groot (20 of 80 runs, only `lsp_rename`), so groot saved no turns, tokens or $ on those tasks. The baselines passed 37-39 of 40, so the tasks could not show groot's target case (§1 "Target"). An independent review (2026-12-02) agreed and proposed this order. The user's answers (2026-12-02):

- Clients: any MCP client, but tested on Claude Code first. Copilot, Codex and Antigravity are available to the user for a second-client check.
- Adoption is mainly a matter of the agent's instructions, like the user's own CLAUDE.md that lists the CLI tools. So a ready instructions block is an item, and it is tested.
- Always-loaded tools cost about 300 tokens per request. That is fine: some precision in favor of tokens (§1 Positioning).
- Answered by the user on 2026-12-02 after item 6: no, groot stays with all tools; the README leads with refactors (item 7).

Build order. `needs` shows the dependencies. Rules: the same as A8.

1. `always-load` (needs: —) — mark `lsp_rename` and `lsp_references` with `_meta["anthropic/alwaysLoad"]: true` in `tools/list` (Claude Code 2.1.285+), so the first use costs no `ToolSearch` call. Other clients ignore the field. Measure: turns on the rename tasks, and how often groot is called.
2. `guide-triggers` (needs: —) — the guide names the "who calls X / where is X used" case as the trigger for `lsp_references`, and drops or softens "On tiny repos rg and tsc are fine". The `lsp_references` line says when to use it, not how paging works. Measure: `lsp_references` calls on the callers tasks (now 0 of 20).
3. `agent-instructions` (needs: guide-triggers) — a short, ready block for the user's CLAUDE.md or AGENTS.md (when to use which groot tool instead of `rg`/`sed`), in the README and as a file in `skills/`. Measure: an A/B arm with the block in CLAUDE.md, against groot's server instructions only. **Built:** block of 119 tokens (budget 150), six-arm probe passes with the block only in the `+instr` arms; the paid measurement is `ab-rerun`.
4. `rename-leftovers` (needs: —) — `lsp_rename` lists the text mentions it did not change (comments, doc examples, test titles, and on Python `.name(` calls on untyped values), like the `not searched` lines. Measure: search calls after a rename (now 7 of 8 hono runs and all click runs search by hand).
5. `bench-noisy-tasks` (needs: —) — 5 new A/B tasks where text search gives many false hits (`get` and `invoke` across classes, overloads, aliased re-exports, a cross-package rename; one in Java, mockito). **Built (the user decided on 2026-12-02):** all 5 kept as the `noisy` preset; the pilot cost $1.62 and plain passed 25/25 (one wrong check fixed), so the "plain below about 70%" filter was dropped: correctness is at the ceiling, and groot's value is efficiency and edit safety. No second pilot round.
6. `ab-rerun` (needs: 1-5) — reshaped by the user on 2026-12-02. 8 tasks (the 5 noisy tasks, `hono-rename`, `click-rename`, `hono-callers`), 5 repeats, `sonnet`, Claude Code only, one arm: `plain+groot+instr`. 40 runs, cap $3. Plain baselines come from `ab-noisy-pilot.json` and the full run. Report order: groot use rate per task; then turns, tool calls, tokens, $ and wall time (also on runs that used groot); pass rate only as a guard. Reading fixed in advance: use rate below about 50% = adoption is still the problem; high use but under 2 turns or 15% saved = no efficiency claim, groot is a safe-refactor tool (the open question above). Bigger repos only if there is a signal. A second model and a second client wait for a signal. Java runs: warm jdtls outside the measured time if the harness can do it cheaply. Spend needs the user's OK.
   **Built (2026-12-02):** 40 runs, $2.48 of $3, all valid (Claude Code 2.1.334, sonnet). Use rate 32/40: 5/5 on six tasks, 1/5 on `mockito-mock-answer` and `click-invoke-callers`, so adoption is no longer the main problem (above 50%). Savings of 2 turns or 15% or more on `click-rename` ($0.14 to 0.09, turns 11 to 9) and `tse-typename-rename` (turns 7 to 4), and on `hono-callers` tokens (-29%); `hono-rename` neutral; none on the small find tasks (`hono-static-callers` is slightly worse). The stored mockito plain 0/5 is a wrong check (real 5/5). Pass: better on `hono-callers` and `hono-rename`; `hono-get-callers` was 0/5 because of a groot bug (`lsp_references` named the wrong enclosing symbol). The bug is fixed (`fix-enclosing-name`); the re-run of that cell is 5/5 (median $0.05, 5 turns, plain $0.06, 5 turns). $2.94 in total (the cap was raised to $3.30 for the re-run). Details in `docs/BENCHMARKS.md`.
7. `claims-update` (needs: ab-rerun) — README and §1 say only what was measured. **Built (the user decided on 2026-12-02):** the README leads with refactors (`lsp_rename` edits only the real symbol and lists the text mentions it left; rerun numbers for click rename, tse rename and hono callers), keeps the smaller-output claim labeled as tool output, and claims nothing for small lookups. All tools stay (no refactor-only).

Postponed (no data asks for them now): `name-addressing` (no transcript showed the line number as a barrier); most of Part B (Go/Rust, tree-sitter, `find_symbol`, daemon, plugin API, config file, diagnostics delta, which Claude Code already does). Next candidates after D5, because they fit "safe refactors": file and module rename, code actions.

---

## D6. v0.5 — safe refactors (planned 2026-12-03)

Why: the `ab-rerun` data (D5 item 6) shows groot's value is safe refactors and multi-site callers, not small lookups. Agents used groot in 32 of 40 runs, but only 1 of 5 on the Java and Python callers tasks (`mockito-mock-answer`, `click-invoke-callers`), against 5 of 5 on TypeScript. 0.4.0 is on npm (2026-12-02). The user agreed to this order on 2026-12-03.

Build order. `needs` shows the dependencies. Rules: the same as A8.

0. `dogfood` (needs: —) — groot runs on its own repo: a project `.mcp.json` that starts `node dist/cli.js` (built by `bun run verify`), and the agent instructions block from `skills/groot/agent-instructions.md` in `CLAUDE.md`. The user asked for it on 2026-12-03. Measure: none; it is daily real use while building D6.
1. `callers-adoption` (needs: —) — read the saved `ab-rerun` transcripts of `mockito-mock-answer` and `click-invoke-callers` ($0, no new runs) and find why agents chose `grep` over `lsp_references` there. Fix only on a clear cause, and only in the guide or the instructions (no per-language gap lists). Measure: a small re-run of those two tasks only if there is a fix; spend needs the user's OK. **Done 2026-12-03: no fix.** In 8 of 10 runs agents used grep first with no error; grep was enough (9/10 passed). One run passed `line: 1` and got "symbol not found"; that led to the small fix `fix-not-found-hint`. No re-run (no fix).
2. `file-rename` (needs: —) — a tool that moves or renames a file or module and updates every import, through the language server (`workspace/willRenameFiles`), on TypeScript, Python and Java. Same safety rules as `lsp_rename`: edits only what the server returns, and lists the text mentions it left. The proposal states which servers support it and the output format. Measure: an A/B task with a file move in a medium repo, with and without groot. **Done 2026-12-03: `lsp_move_file` (TS, Java; Python only same-folder renames). A/B `hono-move-url`: groot used 4/4, pass 4/4 vs plain 3/4, no turn or $ saving; the value is safety.**
3. Code actions (organize imports, extract function): not planned. Only if a task or a user asks for it.

Small fixes: `fix-ready-flake` — `test/lsp/server-handle.test.ts` "the wait stops at the import ceiling" failed once in a full local `bun run verify` (2026-12-03; `importStuck` was false), then passed 5 of 5 alone. A timing race in the test or the handle. Done: the retry waits `Math.ceil(rest)` ms.

Small fix: `fix-not-found-hint` — the "symbol not found on line N" output suggests `lsp_workspace_symbol` when the agent has no line (user agreed 2026-12-03).

Small fix: `fix-rename-watch-events` — `lsp_rename` sends no `didChangeWatchedFiles` "changed" events for the files it edits; jdtls then says "out of sync" in its next refactoring. `lsp_move_file` already sends them (found in `file-rename`). Done: `lsp_rename` sends a "changed" event for each edited file it does not move.

Small fix: `fix-move-sibling-imports` — `lsp_move_file` could apply a move with no server edit while files in the old folder still imported it without the folder name (`./math`, `../math`, `from . import math`, a same-package Java class), so those imports broke (found in the review of `file-rename`). Done: when the server returns no edit on a pure move, the old name alone counts in files under the old folder, so the move is refused and lists those lines.

## D7. v0.6 — deeper TypeScript refactors (planned 2026-12-03)

Why: D5 and D6 showed that groot's value is safe refactors. 0.5.0 is on npm (2026-12-03). The user decided on 2026-12-03: TypeScript first, Python as the second check, Java only kept working, no new languages before a later release. The user agreed to this order on 2026-12-03 and asked to add `tsgo-default`.

Language rules for this build order:

- **TypeScript:** every item is built and measured here first.
- **Python:** every item is checked. It works, or the tool says clearly that it is not supported.
- **Java:** stays green in CI. A new tool gets Java only when it needs no Java-specific work.
- **Other languages (Go, Rust):** not in this build order.

Build order. `needs` shows the dependencies. Rules: the same as A8. Items 2, 3, 4 and 5 do not depend on each other and can run in parallel worktrees.

1. `close-old-points` (needs: —) — close the three points that wait since v0.2 (C7 results). Docs only. **Done with this plan:** the user agreed on 2026-12-03:
   - The Python server lookup in `node_modules/.bin` stays (the README documents it); C2 is read as "venv, then `node_modules/.bin`, then PATH".
   - A Python repo with no marker file but with a `package.json` stays skipped by the `lsp_workspace_symbol` warm-up. Accepted.
   - The 1.8x target for tasks 1-11 like for like is dropped: §1 says refactors first, tokens second.
2. `move-polish` (needs: —) — **done (branch `move-polish`).** A small fix for `lsp_move_file`. The first call does not refuse only because dependent projects are not loaded yet. Error texts for moves say "move", not "rename" or "symbol". Measure: calls per move on `hono-move-url` (was 2, target 1; now 1, see BENCHMARKS).
3. `py-move-check` (needs: —) — a spike at $0: why Python moves work only inside one folder. Fix it if the server can do it. If not, the refusal stays and says so. No Python-only workaround in tool or core code. **Done 2026-12-03 (S10): outcome B. basedpyright 1.40.2 renames only the last module name in `willRenameFiles` (same on flat, `src/` and namespace layouts, any request variant); the refusal stays and now says so.**
4. `tsgo-default` (needs: —) — **Done 2026-12-03: see "Spike S9 result" below.** tsgo as the default TS engine for TS 6 workspaces too (S4 in C3: cold start about 10x faster, 0 missing references on macOS). A spike first, then the switch. The spike must answer:
   - Linux CI: the S4 checks pass there (the open gate from S4).
   - Where the tsgo binary comes from in a TS 6 workspace (today it comes from the workspace's `typescript@>=7`), and what it costs in install size.
   - Tool parity on tsgo: `lsp_rename`, `lsp_move_file`, and the requests that items 5 and 6 need. A tool that tsgo cannot serve keeps ts-ls for that call, or the default does not change.
   - `lsp_diagnostics`: S4 saw TS 7-only errors on 2 of 8 TS 6 configs. The agent must not get errors that the project's own `tsc` does not report.
   - `GROOT_TS_ENGINE=ts-ls` stays as the way back, and the fallback to ts-ls on a failed start stays.
   - Measure: cold start and RSS on hono and typescript-eslint, and the full test suite on both engines.
   - Found in `code-actions`: on a TS 6 workspace tsgo's import quick fixes are not usable (`.js` subpath candidates such as `@vue/shared/src/index.js`, added semicolons, a 4-space re-indent it cannot be told per file), so under a tsgo default `lsp_fix_imports` must use ts-ls there.
5. `code-actions` (needs: —) — a new tool, limited to import work: organize imports, add missing imports, remove unused imports, for the files the agent names. Same safety rules as `lsp_rename`: it applies only what the server returns. Use case: after the agent moves or deletes code, the imports are wrong, and the agent fixes them by hand (it searches for the right import path through aliases and barrels, then runs the type check again). Measure: one A/B task with and without groot in a repo with path aliases. The README claims it only if the task shows a gain. Organize (sorting) was dropped on 2026-12-03: spike S12 shows it rewrites import blocks the agent did not touch, in the server's style. **Done 2026-12-03: `lsp_fix_imports` (TS on ts-ls and tsgo; Python adds only; Java not supported). A/B `vue-fix-imports`: groot used 5/5, pass 5/5 both arms, no turn or $ saving (turns 7 to 8); no README claim.** **Provisional (see Judgement reset, 2026-12-04):** the reason only; the removal is an event. Removed in v0.7 (D8 item 3): no gain, and agents never called it on their own.
6. `move-symbol-spike` (needs: —) — a spike: can the TS server move a function or a class to another file and update every import, through LSP, on ts-ls and on tsgo? No tool in this build order. It becomes an item of the next build order only if the spike shows it is reliable. **Done 2026-12-03 (S11, A7): not reliable, so it is dropped. tsgo offers no move refactor (0 of 8). ts-ls passes 5 of 8: it leaves broken imports in a second tsconfig project (hono tests) and can only create a new file. No tool: dropped from the next build order because neither engine moves a symbol reliably; revisit when a server release changes this.**
7. `release-v0-6` (needs: 1-6) — version 0.6.0. The README says only what was measured. **Done 2026-12-03: version 0.6.0; the README lists `lsp_move_file` and gives one measured line (first call about 0.1 s on hono). The npm publish is the user's step.**

Not in this build order (no data asks for them): diagnostics delta, tree-sitter and `find_symbol`, the daemon, the config file, the plugin API, `name-addressing`, `offset` for `lsp_diagnostics`, Go and Rust.

Risk: items 5 and 6 have no measurement behind them yet. They come from the "safe refactors" direction, not from transcripts. So item 5 has an A/B task, and item 6 is only a spike.

### Spike S9 result (2026-12-03): tsgo as the default on TS 6 workspaces — gate passes, with exceptions

Phase 1 of `tsgo-default` (OpenSpec change `tsgo-default`, design decisions 1-4). tsgo is TypeScript 7.0.2 (`tsc --lsp --stdio`, the repo's dev dependency, through `GROOT_TS_ENGINE=tsgo` + `GROOT_TS_SERVER_PATH`); ts-ls is typescript-language-server 6.1.0 with the workspace TypeScript 6.0.3. hono and typescript-eslint at the S1 SHAs. macOS arm64 (Apple M3 Pro, 18 GB, 3 cold runs) and Linux x64 (GitHub Actions `ubuntu-latest`, 4 cores, 16 GB, 5 cold runs, a temporary CI job in draft PR #63). No change to `src/` or to the root dependencies. Scripts: `spikes/s9-tsgo-default.ts`, `spikes/s9/`, the S4 phases with `S4_OUT`. Results: `spikes/results/s9-*`.

- **Q1. Linux: pass.** The S4 bakeoff and readiness on ubuntu x64: tsgo 0 missing references after dependents on both repos, rename edits = references, `prepareRename` 15/15, 5/5 clean exits. With the pull rule that groot ships, tsgo is ready 259 ms (hono) and 114 ms (typescript-eslint) after the open, 0 caps, references correct 5/5. The extra references on typescript-eslint (134 per run, equal on both engines) are the ground-truth gap from S4. The CI tsgo fixture tests were already green on ubuntu.
- **Q2. Binary source and install size: pass (the size is the user's decision).** A packed groot with a pinned `typescript-7: npm:typescript@7.0.2` alias, installed through `npx` and `bunx` with an empty HOME: the native binary resolves from the alias and runs on all four (macOS arm64 and Linux x64, both runners). Only the machine's platform package is installed.
  - Installed `node_modules` of groot: 44,444,851 bytes today; with TS 7: 74,440,504 on macOS arm64 (+29,995,653, +67%) and 74,888,383 on Linux x64 (+30,443,532, +68%).
  - Added per platform, packed / unpacked bytes: `typescript@7.0.2` 365,612 / 2,497,498, plus one native package: darwin-arm64 9,270,373 / 27,498,111; darwin-x64 10,057,523 / 28,815,671; linux-x64 9,669,334 / 27,945,990; linux-arm64 8,900,516 / 26,717,198; win32-x64 9,776,626 / 28,365,027; win32-arm64 8,900,840 / 26,801,387. For comparison, the bundled TS 6 is 4,515,854 / 24,346,827.
- **Q3. Tool parity: pass for `lsp_rename` and `lsp_move_file`.** On hono and typescript-eslint, the dry-run output of 3 renames and 1 file move per repo is the same text on both engines. All TS tool tests on the TS 6 fixtures with tsgo forced (294 tests): every rename, move, references, definition, outline, workspace-symbol and diagnostics golden is unchanged. 6 goldens differ, none wrong:
  - hover: TS 7 prints `(alias) function add(a: number, b: number): number` on one line (ts-ls: two lines);
  - `symbol_brief`: tsgo lists callers with the enclosing function (and top-level calls), ts-ls lists uses;
  - rename on a module path string: tsgo answers "File rename is not supported", ts-ls returns a file edit that groot aborts;
  - on typescript-eslint, `lsp_references` for `getParserServices` gives 147 on tsgo and 151 on ts-ls: tsgo counts the 4 overload signatures in the declaring file as the declaration. Rename edits the same 152 sites on both.
- **Q3 for items 5 and 6: requests.** On the fixture with a probe file:
  - tsgo `codeActionKinds`: `quickfix`, `source.organizeImports`, `source.removeUnusedImports`, `source.sortImports`, `source.fixAll`. All answers are `WorkspaceEdit`s; tsgo has no `executeCommandProvider`. There is no `source.addMissingImports` kind: the quickfix "Update import from ..." and `source.fixAll` add the missing import. tsgo offers no refactors at all: no move to a file or to a new file.
  - ts-ls: `source.organizeImports.ts`, `source.removeUnusedImports.ts`, `source.sortImports.ts`, `source.addMissingImports.ts`, `source.removeUnused.ts`, `source.fixAll.ts` as `WorkspaceEdit`s; quickfixes carry an edit and an `_typescript.applyCodeActionCommand` command; refactors run through `_typescript.applyRefactoring`, including "Move to a new file" (`refactor.move.newFile`). "Move to file" with a target is not offered.
  - So item 5 can use tsgo (organize, remove unused, and add missing through fixAll or the quickfix), and item 6 (move symbol) can only use ts-ls today.
- **Q4. Diagnostics: decision 3 is needed, and its cost passes.**
  - hono `tsconfig.spec.json`: `tsc` 6 reports 0 errors, `tsc` 7 reports 4 (2 unused `@ts-expect-error`, 2 overload errors in `src/hono.test.ts`). `lsp_diagnostics` through groot on tsgo returns all 4; on ts-ls the file is clean. So without decision 3 the agent would get errors the project's own `tsc` does not report. typescript-eslint eslint-plugin build: the CLI shows 4 `TS2345` turned into `TS2739` (project outputs not built), but through LSP both engines give the same answer.
  - Cost, one groot session (first definition, references and dry-run rename on the 3 symbols, then `lsp_diagnostics` on 1 file and on the 3 declaration files), macOS, medians of 3. Today (ts-ls) / split (tsgo + a ts-ls for diagnostics only) / tsgo only:
    - hono, server RSS at the end: 1720 / 1190 / 437 MB. First diagnostics call: 476 ms (warm ts-ls) / 1252 ms (cold ts-ls) / 3 ms. First call of the session: 1659 / 127 / 81 ms. Whole session: about 6.2 / 2.7 / 0.4 s.
    - typescript-eslint, server RSS at the end: 2076 / 2023 / 970 MB. First diagnostics call: 517 / 1290 / 44 ms. First call: 1419 / 97 / 56 ms. Whole session: about 8.4 / 4.7 / 2.0 s.
  - By the bar in design decision 2 (RSS of both servers at most ts-ls alone; the first diagnostics call not slower than today's cold first call): pass on both repos. The margin is small on typescript-eslint (97% of today's RSS once diagnostics ran), and the first diagnostics call is about 0.8 s slower than on today's already-warm ts-ls.
- **Q5. TS 6 configs that TS 7 does not accept: pass (detectable).** Fixtures with `ignoreDeprecations: "6.0"` (TS 6 compiles them clean). With `baseUrl` and bare imports (`lib/util`), tsgo is wrong: 0 references and a `TS2307` error. With `baseUrl` + `paths`, `moduleResolution: node10` or `classic`, or `target: es5`, references are correct. In every case tsgo publishes diagnostics for `tsconfig.json` with `TS5102` (removed `baseUrl`), `TS5108` (removed option value) or `TS5090`, 45-78 ms after the first open (the first pull answers at about 30 ms). groot can read that push and use ts-ls for such a root.
- **Measures (medians).**
  - Cold start to the first correct definition: macOS hono tsgo 176 ms vs ts-ls 1473 ms, typescript-eslint 123 vs 1215 ms; Linux hono 258 vs 2722 ms, typescript-eslint 162 vs 2236 ms.
  - RSS after the first answer: macOS hono 204 vs 953 MB, typescript-eslint 119 vs 810 MB; Linux 177 vs 929 and 102 vs 797 MB. After all symbols with dependents: macOS typescript-eslint 705 vs 1222 MB (hono 170 vs 1552 MB, macOS memory compression makes this one noisy); Linux hono 279 vs 1546 MB, typescript-eslint 881 vs 1251 MB.
  - Test suite: `bun run verify` (ts-ls default) 921 pass, 9 skip, 0 fail. With tsgo forced on the tool tests: 283 pass, 2 fail (status lines that expect the `workspace` source), 6 golden diffs (Q3); integration and core tests: 4 more fail, all engine-specific (tsserver children, the override source, the guide line).
- **Gate verdict: pass, with exceptions** (design decision 2). No question failed. The exceptions phase 2 must keep: diagnostics on a TS 6 workspace come from ts-ls (Q4); a root whose `tsconfig.json` gets a `TS5102`/`TS5108`/`TS5090` push from tsgo uses ts-ls (Q5); item 6 (move symbol) needs ts-ls. Open for the user: the bundled TS 7 size (Q2) and the §1 "Default TS engine" row. §1 is unchanged by this spike.
- **Phase 2 built (2026-12-03, product owner "go").** tsgo is the default on every workspace, from a bundled `typescript-7` (pinned 7.0.2) when the workspace has no TS 7. Two exceptions: on a workspace below TS 7, `lsp_diagnostics` comes from a second ts-ls server with the workspace TypeScript (lazy, idle timer and server budget, its own `groot_status` line); a tsconfig push with `TS5102`/`TS5108`/`TS5090` makes ts-ls serve the root. The move-symbol exception was dropped (S11: no `lsp_move_symbol` tool). Measured on the built code, macOS, medians of 3, one groot session as in Q4, today's ts-ls vs the new default:
  - hono: first call 1547 vs 124 ms; references and dry-run renames 4050 vs 316 ms; server RSS before diagnostics 1700 vs 439 MB, at the end 1704 vs 1197 MB; first diagnostics call 477 ms (warm ts-ls) vs 1190 ms (cold diagnostics server).
  - typescript-eslint: first call 1383 vs 98 ms; references and renames 6165 vs 1779 ms; RSS before diagnostics 2159 vs 962 MB, at the end 2166 vs 1992 MB; first diagnostics call 516 vs 1241 ms.
  - Installed through `npx` and `bunx` (packed tarball, empty HOME, macOS arm64): 74,447,326 bytes of `node_modules` (today 44,444,851); the native binary resolves on both runners. The groot tarball itself: 76,165 bytes packed, 282,071 unpacked.

---

## D8. v0.7 — ambient help: errors with the edit, and a code map (planned 2026-12-04)

**Provisional (see Judgement reset, 2026-12-04):** read "Judgement reset (2026-12-04)" in D9 first. The verdicts in D8 and in its spike results are not decisions. The numbers stay.

Why: the user's goals for groot (2026-12-04) are that agents finish refactors in fewer turns, and that agents understand the code structure better through symbols. In short: bring to an LLM what LSP brings to people, with tree-sitter where it helps. **Provisional (see Judgement reset, 2026-12-04):** The lesson from D7: items that came from a measurement gave the wins (1 call per move, first calls about 10x faster), and items that came from an idea did not (`lsp_fix_imports` showed no gain, two spikes ended in "the servers cannot do it"). People do not call LSP: it works around them. An agent must choose to call a tool, and every call is a turn. So this build order puts information into answers the agent already gets, and adds one map for structure. The user agreed to this order on 2026-12-04.

Language rules: the same as D7 (TypeScript first, Python as the second check, Java only kept green in CI, no new languages). **Changed 2026-12-04 (the user): TypeScript and JavaScript are the only focus. Python and Java are frozen at the 0.6 level: code, fixtures and tests stay, no new work. Their real-server tests (`test/tools/python.test.ts`, `test/tools/java.test.ts`) leave `bun run test` and `bun run verify`, which now run in parallel (`bun test --parallel`). Run them with `bun run test:frozen` (Java also needs `GROOT_TEST_JAVA=1`, jdtls and a JDK 25+). In CI they run only by hand (`workflow_dispatch`, job `frozen-languages`).**

Process for this build order (agreed with the user on 2026-12-04, because the full process was too slow for small items):

- A small item or a spike is one branch and one pull request, with no OpenSpec proposal step. Its result goes into this file.
- A new tool, or a change that touches every user, keeps the full process: OpenSpec change, build, and a review by a fresh agent.
- One short report per item, at its end.

Build order. `needs` shows the dependencies. Items 1, 2, 4 and 8 do not depend on each other and can run in parallel worktrees.

Goal 1: fewer turns in refactors.

1. `edit-diagnostics` (needs: —) — `lsp_rename` and `lsp_move_file` return the new errors in the files they changed, in the same answer. Today the agent spends one more turn on a type check after a refactor. On a workspace below TypeScript 7 the errors come from the ts-ls server (the D7 rule: no errors that the project's own `tsc` does not report). Measure: turns per refactor task on the existing A/B tasks, with and without it. Full process.
   **Provisional (see Judgement reset, 2026-12-04):** the reason "no measured gain" only; the closing is an event. **Closed 2026-12-04 without a merge (PR #72 closed): no measured gain, and edits got slower. The branch `edit-diagnostics` stays for its run records.**
2. `edit-hook-spike` (needs: —) — a spike: in Claude Code, a hook reports new errors after the agent's own `Edit`, with no tool call. It answers: can a hook reach a running groot, what does it cost per edit, and does it save turns on one task. Only for clients with hooks, so no product change in this build order. **Provisional (see Judgement reset, 2026-12-04):** **Done 2026-12-04 (S14): no product item; see "Spike S14 result" below.**
3. `fix-imports-verdict` (needs: 1) — keep or remove `lsp_fix_imports`. The data: how often agents call it on their own in the A/B runs of item 1 and in dogfood use, and whether it saves turns there. If it does not, remove the tool and get its 94 schema tokens back. **Provisional (see Judgement reset, 2026-12-04):** the reason only ("it saved nothing"); the removal is an event and the counts stay. **Done 2026-12-04: removed.** The D7 A/B task `vue-fix-imports` (built for the tool): agents called it 5 of 5 times and it saved nothing (7 to 8 turns, same cost, same pass rate). In the D8 item 1 runs (`hono-rename`, `hono-move-url`, 18 runs) agents called it on their own 0 times (the run records are on the parked `edit-diagnostics` branch, draft PR #72), and there is no dogfood use on record.

Goal 2: understand the code structure.

4. `code-map-spike` (needs: —) — a spike: a tree-sitter map of a folder or a repo (files, classes, functions with signatures, inside a token budget), with no language server. It answers:
   - Gain: one exploration task on a medium repo ("where is X handled", "how does Y work"), with and without the map: turns, tokens, pass rate.
   - Cost: install size and start time of tree-sitter with the TypeScript, Python and Java grammars, through `npx` and `bunx`.
   - Cold starts: how long Python and Java servers take before the first `outline` answer on the bench repos (not measured in D7).
   **Provisional (see Judgement reset, 2026-12-04):** **Done 2026-12-04 (S13): no gain by the rule; see "Spike S13 result" below.**
5. `code-map` (needs: 4) — the tool. Only if the spike shows a gain. Full process. **Provisional (see Judgement reset, 2026-12-04):** **Dropped 2026-12-04: no gain by the rule; agents never called the map in 10 runs.**
6. `module-graph` (needs: 5) — which files and folders import which: "what depends on this module", "what does this folder use". It comes from the same tree-sitter pass as the map. Only if item 5 is built. **Provisional (see Judgement reset, 2026-12-04):** **Dropped 2026-12-04: it depends on item 5, which is dropped.**
7. `cold-outline` (needs: 4) — `outline` answers from tree-sitter while the Python or Java server is still starting. Only if item 4 shows that those starts cost real time. **Provisional (see Judgement reset, 2026-12-04):** the drop only; the start times are measurements. **Dropped 2026-12-04: Python and TypeScript answer cold in about 0.3 s; only Java waits (7 to 17 s).**

Proof and reach.

8. `other-clients` (needs: —) — run groot in Codex CLI and Gemini CLI: it starts, lists the tools, and one refactor task is measured with and without groot. §0 says "works with any MCP client", and this was never tested. These clients have no LSP tool of their own, so the gain may be larger there. Needs the user's accounts for those clients.
   **Done 2026-12-04 (S15), Codex CLI only: it works; see "Spike S15 result" below.** Gemini CLI is not installed, so it was skipped and stays untested.
9. `post-release-docs` (needs: —) — the status line says that 0.6.0 is published. **Done with this plan:** the user published 0.6.0 on npm on 2026-12-04; tag `v0.6.0` is pushed.
10. `release-v0-7` (needs: 1-4, 8, 9; items 5, 6 and 7 are dropped) — version 0.7.0. The README says only what was measured.
   **Moved 2026-12-04 to D9 item 7 (`release-v0-7`).**

**Provisional (see Judgement reset, 2026-12-04):** The spike in item 4 showed no gain, so items 5, 6 and 7 dropped out on 2026-12-04 and v0.7 is smaller.

Not in this build order: Go and Rust (the user's rule: no new languages yet), `lsp_move_symbol` (S11: the servers cannot do it; run `spikes/s11-move-symbol.ts` again when a server release lists `refactor.move`), the daemon (tsgo cut the memory, the gate is not open), the config file, the plugin API.

CLI: the line "The CLI is not planned" (C2, and the gated note in Part B) is reopened by the user's decision of 2026-12-04, for spike S16 (`cli-spike`, groot as a shell command). See "Spike S16 result" below.

Open question for a later build order (the user's decision): tree-sitter could let groot do refactors that the servers cannot (move a symbol, fix Python imports on a move to another folder). Then groot rewrites code by its own rules, and "apply only what the server returns" no longer holds. That changes the product from a bridge to LSP into a refactoring engine. It is not in D8.

Risk: items 4 to 7 are a guess until the spike. So the spike comes first, and the tools come only after it.

### Spike S13 result (2026-12-04): agents did not call the map; drop items 5, 6 and 7

**Provisional (see Judgement reset, 2026-12-04):** the verdict in the heading and in this section. The numbers are measurements and stay.

D8 item 4 (`code-map-spike`). Prototype `spikes/s13-code-map.ts` with `spikes/s13/map.ts`; measure scripts `spikes/s13/*`, `spikes/s13-compare.ts`; raw data `spikes/results/s13-*` and `bench/results/ab-codemap.json`. Runtime: `web-tree-sitter` 0.27.2 (wasm) with the grammar wasm files of `@vscode/tree-sitter-wasm` 0.3.1. No native build, no install scripts, the same code runs under Bun and Node 24. Claude Code 2.1.336, sonnet, effort medium. Total spend $1.89.

**The map.** Files by folder, top-level symbols (functions, classes, interfaces, types, enums, consts, namespaces) with one-line signatures and lines, methods one level down. Test and fixture files are one count per folder. When the budget is too small it degrades in this order: full → method names only → no method lists → names only, one line per file → exported names only → folder counts. The last line says the level and what was left out, with counts.

**Rule, fixed before the paid run** (`spikes/results/s13-ab-plan.json`, the D7 item 5 rule): per task, the map arm against groot 0.6 by medians. Gain: equal or better pass count, and 2 fewer turns, or 15% fewer input tokens, or 15% lower cost. The map wins if one task gains and the other does not lose.

**a. Gain: none. The map was never called.** Two exploration tasks, no tool named in the prompt: `hono-request-flow` (how a request gets from `app.fetch` to the handler) and `tse-parser-option` (which files, types and functions to change to add a parser option). 5 runs per arm. The map arm is groot 0.6 behind a spike proxy that adds `code_map`, plus one line in the server hints and one in `CLAUDE.md`.
- hono: plain 5/5, 3 turns, $0.048, 51k input tokens. groot 5/5, 4 turns, $0.055, 56k. map 5/5, 4 turns, $0.059, 59k.
- tse: plain 5/5, 4 turns, $0.057, 68k. groot 4/5, 5 turns, $0.072, 96k. map 5/5, 5 turns, $0.071, 96k.
- `code_map` calls: 0 in 10 runs. 7 of 10 runs loaded tool schemas first (one even loaded `code_map`), then used `grep` on a name from the prompt or an existing option, and read 0 or 1 file. No groot tool was called in any groot or map run either.
- By the rule: no gain on either task (turns equal; cost +7% and -1%). The one pass difference on tse is a single run in the groot arm.

**b. Content against what exists** (tokens, o200k proxy):
- hono `src` (190 source files): map 1 call, 4,800 at budget 5,000 (exported names), 29,300 in full. `outline` per file: 190 calls, 24,800 (depth 1: 16,000), 2.4 s.
- tse `packages/typescript-estree/src` (56 files): map 2,200 (names), 8,700 full. `outline`: 56 calls, 10,700 (depth 1: 4,800).
- click `src/click` (17 files): map 1,400 (names), 15,100 full. `outline`: 17 calls, 8,700 (depth 1: 3,000).
- `lsp_workspace_symbol`: 100 to 310 per query, but it needs a name. It gives no folder view.
- So the map gives the same picture in 1 call instead of 17 to 190. It is a real saving only for an agent that wants the picture, and the agents in (a) did not.

**c. Cost: small.**
- Install, darwin arm64, from a packed tarball with empty caches: both packages as dependencies add 26.8 MB unpacked (registry tarballs 1.2 + 2.1 MB; 17 grammars ship). Only the 5 grammars inside groot: 8.8 MB unpacked, 0.46 MB packed (of `web-tree-sitter`'s 4.7 MB, about 0.4 MB is needed). groot today installs about 74 MB.
- First call: runtime init 3 ms, 5 grammars 11 ms, 16 ms in total. Cold `npx` 0.6 to 1.2 s, cold `bunx` 0.44 to 0.47 s.
- Map of a whole repo, new process each time: hono (462 files) 0.55 s Bun, 0.68 s Node; vue (529) 0.75 to 0.9 s; tse (2,859) 1.2 to 1.4 s; mockito (1,016) 0.5 s; click 0.26 s. One folder takes under 0.1 s. No cache is needed at this size.

**d. Cold starts of the existing servers** (groot start to the first `outline` answer, fresh copy each run):
- Python (basedpyright, click): 0.34 s, 3 runs.
- TypeScript (tsgo, hono): 0.29 to 0.35 s.
- Java (jdtls, JDK 25, mockito): 17.0 s when it also starts the Gradle daemon, 6.6 s with the daemon already up.

**e. Quality limits seen.**
- Parse errors: 8 of 293 hono source files (the TS grammar 0.23.2 fails on newline-separated call signatures in interfaces), 3 in tse, 2 in vue, 0 in click and mockito. tree-sitter recovers; the symbols are still listed.
- Signatures cut at 110 characters: 16 to 24% in TS repos (long object types and inline option types), 14% in click, 6% in mockito.
- Tests and fixtures need path rules: 1,802 of 2,859 tse files are tests or fixtures. Without the rule the repo map is mostly fixture folders.
- Exported is a syntax guess: `export { a }` lists are read, barrels are only counted (`5 re-exports`), not resolved.
- One degrade level for the whole map is a cliff: hono `src` goes 29k → 6.6k → 4.8k → 1.6k tokens. A product would need levels per folder.
- Signatures read well where the code has written types (TS, Java, typed Python). Untyped Python and JS show only parameter names.

**Provisional (see Judgement reset, 2026-12-04):** **Verdict by the rule: no gain.** The cost is low; the blocker is that agents do not call the tool. On these tasks the first move is a `grep` for a name from the prompt, and 3 to 5 turns finish the task.

**What this result means, and what it does not.** The two tasks finish in 3 to 5 turns with `grep`. They sit at the floor, so no tool could show a gain on them. The result says that agents do not reach for a map, or for any groot read tool, on tasks like these. It does not say that a map has no value on a hard orientation task. The open question about tree-sitter stays with the user (see above). Look at a map again only with evidence from real sessions, where an agent runs chains of `ls`, `find` and reads to learn a folder.

**Provisional (see Judgement reset, 2026-12-04):** Recommendations:
- Item 5 `code-map`: **dropped 2026-12-04.** No calls in 10 runs, even with a hint in the server instructions and in `CLAUDE.md`. Look again only with evidence from real sessions of agents running chains of `ls` and `find` to learn a folder.
- Item 6 `module-graph`: **dropped 2026-12-04.** It needs item 5.
- Item 7 `cold-outline`: **dropped 2026-12-04.** Python answers `outline` in 0.34 s, the same as TypeScript. Only Java waits (7 to 17 s), and Java is only kept green. Not worth a tree-sitter dependency.

### Spike S14 result (2026-12-04): an after-edit error hook works only as a client-specific recipe; no product item

**Provisional (see Judgement reset, 2026-12-04):** the verdict "no product item" in the heading and in this section. The numbers and the facts about what a hook can reach stay.

D8 item 2 (`edit-hook-spike`). Scripts `spikes/s14-edit-hook.ts` (latency), `spikes/s14-ab.ts` (A/B), hook `spikes/s14/hook-tsc.mjs`. Raw data `spikes/results/s14-*`. Claude Code 2.1.336, hono (TypeScript 6.0.3), tsgo 7.0.0-dev, sonnet, 3 repeats per arm. Total spend about $1.1.

**What the docs say.**
- Event: `PostToolUse`, matcher `Edit|Write|MultiEdit`. stdin is JSON with `tool_name`, `tool_input.file_path`, `cwd`, `session_id`.
- Output reaches the model only as JSON `hookSpecificOutput.additionalContext` (wrapped in a system reminder next to the tool result, cut at 10,000 characters), or as exit code 2 with stderr. Plain stdout does not reach the model on `PostToolUse`. Default timeout 600 s, set per hook.
- Hooks come from settings (user, project, local), plugins and skills. An MCP server cannot ship a hook. So groot cannot install one itself.

**a. Can a hook reach a running groot?** Yes, but the answer does not reach the model.
- Claude Code has a hook type `mcp_tool`: it calls a tool on a configured MCP server, with `${tool_input.file_path}` in the arguments. I tested it with `lsp_diagnostics` on the running groot. It fired and got the right error (`TS2322`). But the text is treated like plain stdout: it showed as a "hook success" line and the agent answered "NONE" when asked what errors it was told about. To reach the model, a tool would have to return the JSON `additionalContext` form. That is a product change, and it would break the rule "tool output is plain text".
- Options and cost per edit on hono (medians of 3, one edited file, milliseconds):
  - Project `tsc -p tsconfig.spec.json`, incremental: 730 to 770 (first run 4,000). Same errors as the project's own check, by definition. This works with a command hook and no groot.
  - `tsgo` CLI on the same project: 130. It reports 5 errors on the clean repo that `tsc` does not (a JSX test), so it breaks the trust rule. Not usable as the checker.
  - Cold groot (new server per edit, `lsp_diagnostics` on the one file): 1,080 to 1,390. It sees only the edited file.
  - Warm groot (the same process, through `mcp_tool`): 30 to 55. First call 1,300.
  - A socket from the hook to the running groot: not tested. It needs a daemon-like listener in groot, and a client side command (for example `groot-mcp check <file>`). Out of scope.
- A single file check misses cross-file breaks: renaming the export in `url.ts` gave 1 error in that file from groot, and 3 errors in 3 files from `tsc`.

**b. Does it save turns?** Task: change `mergePath` to take one array argument, and update all callers (the plain `mergePath` rename did not work as a test: the agent used `sed` and the hook never fired; raw in `s14-ab-rename-sed.json`). Agent has no groot tools. Hook = the `tsc` command hook above, with `additionalContext`.
- Free run (3 + 3): agents edited with `sed` or `Bash` in 5 of 6 runs and used `Edit` in only 1, so the hook fired in 1 of 3 hook runs. Pass 6/6. Turns 6, 7, 6 (control) against 6, 6, 8 (hook). Cost $0.06 to $0.08. No effect.
- Edits forced through `Edit` (`sed`, `perl`, `awk`, `python3` and `node` shell calls denied), 3 + 3:
  - Pass: 3/3 both arms.
  - Turns: 16, 17, 15 (control, mean 16.0) against 14, 14, 14 (hook, 14.0).
  - Tool calls: 15.0 against 13.0.
  - Cost: $0.097, $0.131, $0.101 (mean $0.110) against $0.111, $0.102, $0.110 (mean $0.108). Output tokens 4.5k to 5.2k against 4.5k to 4.8k. No saving in dollars: the hook text adds input tokens (cache read 163k to 182k against 146k to 196k).
  - Separate type check: the control ran `tsc` in 2 of 3 runs. The hook arm ran it in 2 of 3 runs too. The agent does not trust the hook as a final check.
- Result: 2 fewer turns on a forced-Edit task, no saving in cost, n = 3, and no effect when the agent edits with `sed`. The forced condition is artificial.

**c. Noise.** On the forced-Edit task, each hook run fired 6 to 7 times and reported errors 5 to 6 times. Error counts after each edit: 24, 22, 21, 20, 19, then 0 (and 24, 24, 5, 3, 2, 1, 0). Almost every report was an error that only existed because the agent was between two edits of one change. The agent did not stop for them (pass 3/3, no extra turns), but it read about 100 error lines per run that it would have found out in one final check. Hook time per edit was 0.9 s when incremental, 3 to 5 s on the first and the last edit.

**Provisional (see Judgement reset, 2026-12-04):** the verdict and the value reasons (the gain, the noise, "not worth"); the facts about hooks are not provisional. **Verdict: no product item.** Reasons:
- The reach is one client. Hooks exist in Claude Code and a few others; groot's promise is any MCP client.
- groot cannot ship the hook, and the only route to a running groot (`mcp_tool`) does not feed the model without a JSON-returning tool.
- The project's own `tsc` as a command hook needs no groot at all, and it is the only checker that meets the trust rule at 0.7 s.
- The gain is 2 turns in 16 on a task shaped to fit it, with no saving in cost. Most of the reports are mid-change noise.
- Not worth a `groot-mcp check <file>` command or a socket. If the user wants it, a short recipe in the README (a 20-line command hook that runs the project's `tsc`) is enough, and it needs no code in `src/`.
- Item 1 (`edit-diagnostics`) is the better route: the errors come in the answer of a refactor tool the agent already called, in any client.

### Spike S15 result (2026-12-04): groot starts in Codex CLI and its tools work; no gain on two refactors

**Provisional (see Judgement reset, 2026-12-04):** "no gain" in the heading and in this section. That groot starts and works in Codex CLI is a fact. The numbers stay.

D8 item 8 (`other-clients`), Codex CLI only. Script `spikes/s15-codex.ts`, raw data `spikes/results/s15-*.json`. Codex CLI 0.172.0, its default model `gpt-6-luna` with the default effort, hono at the pinned commit, tasks `hono-rename` and `hono-move-url` from `bench/ab/tasks.ts` (same prompt, same check), a fresh copy per run, 3 runs per arm, arms interleaved. `codex exec --json --ephemeral --ignore-user-config -s workspace-write`. groot is the local build, added per run with `-c mcp_servers.groot.*`. The groot arm also has groot's shipped instructions as `AGENTS.md`. Gemini CLI is not installed: skipped.

**a. Does it start, and are the tools listed? Yes.** Codex lists all 10 tools (`groot_status`, `lsp_definition`, `lsp_diagnostics`, `lsp_hover`, `lsp_move_file`, `lsp_references`, `lsp_rename`, `lsp_workspace_symbol`, `outline`, `symbol_brief`). The language server (tsgo) worked inside the `workspace-write` sandbox: the MCP server runs outside it.

**b. A setting is needed: tool approval.** In `codex exec` the approval policy is `never`, and every groot call failed with "MCP tool call requires approval, but approval policy is never". The agent then did the task with shell commands and told us that groot was blocked. The fix is one config key per server: `mcp_servers.groot.default_tools_approval_mode="approve"`. 18 earlier runs ran without it (files `s15-*-blocked*.json`); they are not used below. A user who runs `codex exec` with groot must set this key, or groot does nothing. This is a doc item for the README (not written here).

**c. Numbers** (medians; per-run values in order, runs 1 to 3). Codex has no turn count: "calls" are shell commands + groot calls + file edits, and "messages" are the agent's text messages. Input tokens include the cached part (about 80 to 95%).
- `hono-rename`, plain: pass 2/3; calls 4, 3, 2 (3); messages 2 in every run; input 95.7k, 74.7k, 50.9k (74.7k); output 666, 596, 307; wall 18.4, 16.1, 15.7 s (16.1).
- `hono-rename`, groot: pass 3/3; calls 5, 7, 6 (6); messages 3 in every run; input 146k, 194k, 177k (177k); output 923, 989, 922; wall 27.7, 30.9, 26.6 s (27.7).
- `hono-move-url`, plain: pass 2/3; calls 7, 16, 12 (12); messages 4, 4, 5; input 232k, 602k, 958k (602k); output 2.1k, 3.1k, 4.0k; wall 47.7, 252.4, 176.5 s (176.5).
- `hono-move-url`, groot: pass 1/3; calls 17, 14, 20 (17); messages 5, 5, 6; input 636k, 1,070k, 1,150k (1,070k); output 2.9k, 3.1k, 3.7k; wall 228.9, 150.0, 165.7 s (165.7).
- Failures: rename plain run 3 changed `src/client` (the check forbids it). move-url plain run 1 left an import of the old path in `src/utils/mount.test.ts`. move-url groot runs 1 and 3 failed only because the agent kept `src/utils/url.ts` as a re-export; the check wants the file gone. The agents in all six move-url runs added a `hono/http/url` package entry, and most kept the old path working. The check is strict on a choice the prompt does not settle; it is not a groot fault, but it can hit both arms.
- By the D7 rule (equal pass count and fewer turns, or 15% fewer tokens): no gain on either task. Codex finished rename in 2 to 7 calls without groot. With groot it made more calls and used more input tokens on both tasks (rename 177k against 75k input; move 1,070k against 602k), and took longer on rename (27.7 s against 16.1 s). On move the median wall time was a little lower with groot (166 s against 177 s), inside the spread of 3 runs. The pass count is 3/3 against 2/3 on rename, but the one plain miss is a single run.

**d. Which tools Codex used on its own** (counts over the 3 runs of an arm; the prompts do not name a tool).
- groot arm, rename: `lsp_rename` 5 (every run), `outline` 2, `lsp_diagnostics` 2, `lsp_workspace_symbol` 1, `lsp_references` 1, `lsp_definition` 1.
- groot arm, move: `lsp_move_file` 5 (every run, 1 to 2 calls), `lsp_diagnostics` 3, `groot_status` 1.
- Shell in the groot arm, rename: `rg` 2, `sed` 1; 1 file edit by Codex's own patch tool in each run. Move: `rg` 12, `cat` 6, `git` 6, `ls` 5, `head` 5, `tsc` 3, `node` 2, `sed` 1, `find` 1; 1 patch-tool edit per run.
- Shell in the plain arm, rename: `rg` 5, `python3` 3, `git` 3, `sed` 1. Move: `rg` 18, `cat` 6, `git` 6, `python3` 5, `sed` 4, `tsc` 3, `head` 2, `find` 2, `ls` 2, `vitest` 1. Edits were `python3` or `sed` scripts, and 2 patch-tool edits in one run.
- So Codex picks the right groot tool for a rename or a move in every run, with no hint beyond `AGENTS.md`. It still uses `rg` to look first and `rg`, `cat` and `sed` for reads, as Claude Code did in S13. It does not trust the result alone: it ran `tsc` or `lsp_diagnostics` after.

**Provisional (see Judgement reset, 2026-12-04):** the "no gain" part only. **Verdict.** "Works with any MCP client" holds for Codex CLI: start, tools listed, calls work, and the agent uses the refactor tools by itself. By the rule there is no gain in Codex on these two tasks (and on two tasks, one model and 3 runs per arm, this is a first signal, not a rate): a plain Codex does a rename in about 3 calls with `rg` and a script. Move needs the approval key and still costs more than plain here.

**Limits.** n = 3 per arm and two tasks. One model. Non-interactive mode only (the interactive TUI asks for approval by itself, so the key may not be needed there; not tested). No turn count in Codex, so "calls" and "messages" stand in. Plain arm has `rg` (the Claude Code A/B hides `rg` and `fd` in plain arms; here it was left on, as a Codex user has it). Token numbers are Codex's own usage events, not a price. Wall time includes the groot start in the groot arm. The `hono-move-url` check is strict about the old path (see c). `--ignore-user-config` removed the user's other MCP servers, plugins and instructions; no `AGENTS.md` was found in `~/.codex`. Quota: no rate-limit or quota error in any run.

### Spike S16 result (2026-12-04): agents call `groot` as a shell command on their own; no daemon needed

**Provisional (see Judgement reset, 2026-12-04):** the adoption verdict ("agents call `groot` on their own") in the heading and in this section: 6 of 6 probe runs are an anecdote, not a rate. The latency and size numbers stay. The shell command as the direction is the owner's decision and is not provisional.

Why: a scan of the user's real Claude Code sessions (about 23,000 tool calls) showed that 82-91% of calls happen in subagents, that agents work almost only through the shell (`cat`, `sed -n`, `rg`), and that groot's MCP tools were called 0 times, even in this repo. Instructions about shell commands ("prefer `rg`") are followed. The user reopened the CLI line for this spike (see the D8 text).

Prototype (branch `cli-spike`): a second front end over the unchanged `ToolCore`, bin `groot` next to `groot-mcp` (`src/groot.ts`, `src/shell/shell.ts`, the shared start-up in `src/boot.ts`). Commands `refs`, `def` (`--no-body`), `outline` (`--depth`), `symbols`, `rename` (`--dry-run`), `--help` (18 lines). A name without a file goes through the workspace symbol search: one exact match runs, several print one ready command per match and exit 2. Root: the nearest folder with `.git`, else the working directory. Output is the existing formatters' text on stdout; errors are one line on stderr, exit 1. Each call starts the server, answers and stops it. Scripts `spikes/s16-measure.ts`, `spikes/s16-probe.ts`, the instruction block `spikes/s16/agent-instructions-shell.md`; raw data `spikes/results/s16-*`. Claude Code 2.1.336, sonnet, effort medium, tsgo. Total spend $0.55.

**1. Latency: fine without a daemon.** New process per call, `node dist/groot.js`, median of 5 (milliseconds):
- hono: `refs compose` 198, `refs mergePath src/utils/url.ts` 202, `refs mergePath` (ambiguous, exit 2) 146, `def compose` 199, `outline src/hono-base.ts` 268, `symbols Router` 178, `rename compose composeAll --dry-run` 212. `rg -n mergePath`: 14.
- typescript-eslint: `refs isTypeAnyType` 631 (48 refs in 19 files), `refs getParserServices <file>` 757 (147 refs in 72 files), `def` 330 to 334, `outline` 93, `symbols` 324, `rename isTypeAnyType isAnyType --dry-run` 677. `rg -n getParserServices`: 133.
- One outlier: the first call on a fresh hono copy once took 2.7 s (disk cache); the other first calls were 0.15 to 0.75 s.
- Python works for free (click, basedpyright): `refs process_value` 1.9 s cold. Java not tried (jdtls needs 7 to 17 s, S13: that one would need a daemon).
- So groot is 10 to 15 times slower than `rg`, but well under the 2 s bar. No daemon is needed for TypeScript.

**2. Output size against the shell way** (o200k tokens, hono, 5 symbols with their file given):
- `groot refs X` against `rg -n X`: mergePath 159 / 1,150, compose 207 / 2,831, HonoRequest 299 / 1,621, parseBody 222 / 2,177, getCookie 188 / 1,044. Sum 1,075 / 8,823 (8.2x less). `rg -nw` is a bit smaller (7,645, so 7.1x less).
- `groot def X` against `cat` of the defining file: 141 / 2,897, 392 / 522, 471 / 3,890 (a 415-line class: the body is cut after 60 lines with a pointer), 152 / 2,123, 184 / 1,121. Sum 1,340 / 10,553 (7.9x less).
- By name only, 3 of the 5 names are ambiguous in hono (`mergePath` and `HonoRequest` also exist in `src/client`, `parseBody` is also a method). That costs one more call, about 40 tokens.

**3. Adoption probe** (fresh hono copy, no MCP server, Agent tool denied; `groot` arm: wrapper on PATH and the 5-line block as `CLAUDE.md`; control: neither; 3 runs each):
- `hono-callers`: groot 3/3 pass, 4 turns each, $0.035 to $0.038. Control 0/3 pass (each missed `request`, the arrow property at `hono-base.ts:530`), 5 turns each, $0.037 to $0.038.
- `hono-rename`: groot 3/3 pass, 5, 5, 4 turns, $0.035 to $0.040. Control 3/3 pass (`grep` + `sed -i`), 4, 4, 3 turns, $0.034 to $0.047.
- `groot` was called in 6 of 6 runs, by the agent's own choice: always `refs mergePath` or `rename mergePath joinPaths` by name, exit 2 with two candidates, then the printed command for `src/utils/url.ts:187`. 2 calls per run, never `--help`. Afterwards the agent still ran one `sed -n` or `grep` to check.
- Delegation (1 run, told to delegate to a subagent): the subagent ran `groot refs` twice in the same way. The main agent had also run it twice before delegating. Pass, $0.094.
- Compare S13 and the dogfood scan: with MCP, the same agents called groot tools 0 times.

**Provisional (see Judgement reset, 2026-12-04):** the adoption part only. **Verdict: the idea passes, as a first signal.** With a 5-line `CLAUDE.md` block, the agent called the shell command by itself in all 6 runs, and a subagent did too in the one delegation run. MCP tools got 0 calls in S13 and the dogfood scan, but those were other tasks and setups, so this is not a direct A/B. Cold calls are 0.1 to 0.8 s on TypeScript, so no daemon is needed. On 5 hono symbols, the answers are about 8 times smaller than `rg -n` or `cat` of the file.

**Limits.**
- n = 3 per arm, two tasks, both on `mergePath` in one repo, one model (sonnet). The 3/3 against 0/3 on `hono-callers` is one missed reference, not a general accuracy rate. They sit at the turn floor, so turns say nothing; the control misses on `hono-callers` are a correctness signal, not a speed one.
- The ambiguous-name round trip happened in every run (`mergePath` exists twice in hono). It works, but it is one extra call. Methods with the same name (`Parameter.process_value`, `Option.process_value`) and test-file locals (12 matches for `Context` in hono) also make lists. The list is not cut yet.
- The root rule is "nearest `.git`, else the working directory". A copy without `.git` uses the working directory.
- Only TypeScript is measured. Python works in a quick try; Java would need a daemon.
- `groot` on PATH was a wrapper in a temp folder. Install (`npx`/`bunx` per call is too slow, per the Part B note) is not designed.
- This is a prototype, built without the full process: no OpenSpec change, no review.

Recommendation: build it as a product item with the full process. Ship the `groot` bin and the shell block next to the MCP server, with the same core. No daemon for now; look again only for Java or if a call goes over 2 s on a real repo.

### Usage scan baseline (2026-12-04)

`bun bench/usage-scan.ts --until 2026-12-04T13:00:00Z` over the local Claude Code transcripts (before the `groot` command was in use). Counts only; tokens are chars/4. The script runs on all local data in about 3 s. Reading calls are code files only. Labels are anonymous, ordered by sessions.

**Note (Judgement reset, 2026-12-04):** these sessions hold real work on several private projects, but the `groot` shell command was not in use in any of that work: some sessions were the development of groot itself, some had an MCP-only setup, and the rest had no groot at all. The 2 `groot` shell calls below were a manual try-out of the freshly built command during setup, not agent usage in real work. So this baseline shows how agents work without groot. It is not evidence about groot.

A session is one main transcript file (`<id>.jsonl`) together with the subagent transcripts in its folder; it counts when it has an assistant line in the period. A project with no such session is left out. An earlier count spoke of 444 session files in five projects: that counted transcript files, subagent files included, not sessions, and covered fewer projects. Rules that are heuristics: the shell is split on `&&`, `||`, `;`, `|` and `&` without a full parser; a search is the first word `rg`, `grep` or `git grep` (segments after a pipe are output filters and are skipped); "symbol-name only" means a pattern that is one camelCase, snake_case or Capitalized identifier (or several joined with `|`) of 4+ characters; a code read is `cat`, `nl`, `head` or `sed -n` on a code file; a rename needs `sed -i` or `perl -pi` with a whole-word identifier swap.

Total, 9 projects: 64 sessions (49 touched TS/JS code), 23,666 tool calls, 85% of them in subagents.
- groot: 2 shell calls (`def`, `refs`, 1 session, 0 errors); 38 MCP calls in 3 sessions. 4 sessions used groot at all.
- Searches in the shell: 8,001, of which symbol-name only 1,426 (18%). The Grep tool was not used.
- Code read through `cat`/`sed -n`/`head`/`nl`: 3,387 calls, about 4.99M tokens, 1,218 whole files. Read tool: 318 calls, about 0.47M tokens, 176 whole files.
- Renames with `sed -i`/`perl -pi` (one identifier for another): 7, 5 over several files.
- Checks: typecheck 866 runs (36 with type errors), test 1,070, lint 430, build 147, verify 167.

Per project (sessions / TS-JS sessions / tool calls / shell searches, symbol-only / shell code reads, tokens / Read tool calls / groot shell + MCP calls / multi-file renames):
- project-1: 18 / 17 / 10,103 / 3,002, 592 / 1,378, 2.16M / 119 / 0 + 0 / 1
- project-2: 14 / 13 / 9,846 / 3,719, 659 / 1,523, 2.03M / 157 / 2 + 0 / 1
- project-3: 11 / 10 / 2,307 / 1,011, 157 / 444, 0.71M / 36 / 0 + 33 / 1
- project-4: 10 / 2 / 658 / 108, 3 / 19, 0.04M / 6 / 0 + 0 / 0
- project-5: 4 / 4 / 434 / 98, 10 / 18, 0.03M / 0 / 0 + 0 / 2
- project-6: 4 / 2 / 222 / 51, 4 / 4, 0.002M / 0 / 0 + 0 / 0
- project-7: 1 / 0 / 10 / 0 / 0 / 0 / 0 + 5 / 0
- project-8: 1 / 1 / 23 / 7, 1 / 1, 0.003M / 0 / 0 + 0 / 0
- project-9: 1 / 0 / 63 / 5, 0 / 0 / 0 / 0 + 0 / 0

Difference from the first throwaway scan (three largest projects): symbol-name searches are 16-20% of shell searches here, not 12-16%, because this script reads flags with an argument (`-g`, `-t`, `-A`) and `-e` correctly and counts a tool call once. Multi-file identifier renames with `sed` are 1 per project, not 7-23: the throwaway rule matched any `s/x/y/` text, including path edits like `s/project/view/`; this one needs a real identifier swap (`s/old/new/`, whole words) in a `sed -i` or `perl -pi` command, so it may miss swaps written with other regex forms. Code read through `cat`/`sed` is shown in tokens here, not as a share of tool output, so it is not comparable. The Read tool is 1-2% of calls here, not 3-4%: this scan counts code files only.

### Spike S18 result (2026-12-04): agents call `groot map`, but it does not shrink orientation; do not build

**Provisional (see Judgement reset, 2026-12-04):** the verdict in the heading and in this section. The numbers are measurements and stay.

D9 item 5 (`map-recheck`). Scripts `spikes/s18-orientation.ts` (session scan), `spikes/s18-map.ts` with `spikes/s18/render.ts` and `spikes/s18/map-lsp.ts` (prototype), `spikes/s18/groot` (dispatcher), `spikes/s18-sources.ts` (sources), `spikes/s18-probe.ts` and `spikes/s18-summary.ts` (probe). Raw data `spikes/results/s18-*` (counts only). Claude Code 2.1.336, sonnet, effort medium, tsgo. Probe spend $2.55 (cap $3).

**1. Orientation work in real sessions** (`--until 2026-12-04T13:00:00Z`, 49 sessions that touched TS/JS code, 459 agents of which 410 subagents, 23,030 tool calls, about 14.2M tokens of tool output; tokens are chars/4). An orientation run is 3 or more calls in a row by one agent that only list or skim: `ls`, `find`, `fd`, `tree`, `eza`, Glob, `wc -l`, `rg --files`, `git ls-files`, `head` of several files, whole-file reads (Read with no range, `cat`, `nl`) of files the session does not edit later. A command that mixes a listing with a search or a `sed -n` is not orientation (a name is in mind).
- Runs: 95 runs, 356 calls (1.5% of all calls), about 845k tokens (6.0% of all tool output). 47 runs hold a listing; only 9 are listings alone; the rest are whole-file reads.
- Where: start of a main session 3 runs (10k tokens), start of a subagent 12 runs (132k), after a failed search 0 (43 of 1,267 pure searches came back empty), in the middle of work 80 runs (704k).
- Repeated listings: of the 12 subagent-start runs, 2 list a folder the main agent had listed before, 5 a folder any earlier agent of the session had listed.
- First move of a fresh subagent: a listing in 18 of 410 (4%), any orientation call in 69 (17%).
- Without the 3-in-a-row rule: 1,195 orientation calls, about 2.6M tokens (18.4% of tool output). Listings alone are 306 calls, about 575k tokens (4.1%); the rest are 886 whole-file reads of files not edited later.
- Per project, run share of tool output: 9.3%, 2.8%, 5.5%, 0%, 0.1%, 20.5%, 32.1% (project-1 to project-7; the last two have 2 and 1 sessions).
- So most orientation is reading whole files in the middle of work, not chains of `ls` and `find`. Listing chains at the start of a subagent are rare (12 in 410 subagents).

**2. The prototype and the two sources.** `groot map [folder] [--budget N]` (default 4,000 tokens): source files grouped by folder, top-level symbols with one-line signatures and lines, methods one level down, tests and fixtures one count per folder. Degrade per folder (the S13 lesson): every folder starts full, and the folder that costs the most drops one level (full → method names → no methods → names → exported names → counts) until the map fits. The last line names how many folders sit at each level and what was left out, with counts. Cold, new process per call, median of 3 (one folder, full map tokens in o200k):
- hono `src` (190 source files, 125 tests): tree-sitter 0.44 s wall (0.33 s to map), 1,212 symbols, full 29.3k tokens, 18% of signatures cut at 110 characters. Language server (tsgo, one `documentSymbol` per file through groot's own core, in one process): 0.88 s wall (0.75 s to map), 1,365 symbols, full 31.0k, 8% cut. ts-ls instead of tsgo: 2.5 s to map.
- typescript-eslint `packages/typescript-estree/src` (56 files): tree-sitter 0.16 s, 355 symbols, full 8.7k, 28% cut. Language server 0.24 s, 371 symbols, full 8.0k, 13% cut.
- At budget 4,000 on hono: 17 (tree-sitter) and 21 (language server) of 69 folders stay full; the rest drop to names, exported names or counts. No single cliff.
- The private repo's `src` (333 files): language server 0.57 s to map, 0.71 s wall; full map 19.4k tokens; at 4,000 tokens 9 of 33 folders stay full.
- Content is close. The server lists a few more names (destructured consts, `declare` lines; re-export lists and overloads are folded the same way as tree-sitter). The server's signatures are read from the source text of the declaration line (no parse), so they are cut less, but a multi-line value shows only its first line.
- Chosen for the probe: the language server. No new dependency (tree-sitter adds about 9 MB unpacked), the same engine as every other `groot` command, under 1 s on 190 files. Tree-sitter is 2 times faster, which does not matter at this size.

**3. Live probe.** A private TS repo of about 45,000 lines, a fresh bare copy per run (`git archive`, no Markdown except one file the code imports, no doc folders, no agent config, `git init`), outside every repo. Three tasks with no domain word for a direct grep: task A, the folders and where a new output format would go; task B, which parts depend on the terminal and which are pure; task C, how a question travels through the code until the answer is printed, given by the main agent to a subagent (Agent tool allowed only in C). Arms, 3 runs each: plain (no groot), groot (`dist/groot.js` on PATH, the `groot instructions` block as `CLAUDE.md`), map (the same, plus `groot map` and one line in the block: `` `groot map <folder>` - the files of a folder with their top-level symbols and one-line signatures, in one call (instead of `ls`, `find` and `cat` to learn a folder) ``). Runner as in S16 (clean env, `--setting-sources project,local`, empty `--strict-mcp-config`, `--no-session-persistence`); the user's own `groot` was taken off PATH. Checklists: 8, 7 and 7 facts (66 points per arm); a fresh agent graded the 27 answers blind to the arm. "Orientation" below = commands with any listing or whole-file segment, plus `groot map`. Sums over 9 runs:
- plain: orientation 32 calls, 31.2k tokens; tool output 44.8k; turns median 5; 52 tool calls; $0.88; score 61.
- groot: orientation 32 calls, 22.0k tokens; tool output 37.8k; turns median 5; 56 tool calls; $0.84; score 54.
- map: `groot map` called in 7 of 9 runs (task A 3/3, B 3/3, C 1/3, in the subagent), always as the first move of that agent; orientation 32 calls, 34.8k tokens (of which `groot map` 19.1k); tool output 41.4k; turns median 4; 45 tool calls; $0.83; score 56.
- Per run on task A, orientation tokens: groot 1.1k, 1.4k, 1.1k; map 3.6k, 3.8k, 2.9k. On task B: groot 3.1k, 3.6k, 3.5k; map 4.3k, 2.5k, 3.8k. The map replaced most `ls`/`find` (on task A, listing or whole-file commands per run fell from 3-5 to 0-1), but its own answer (2.2k to 4.3k tokens) was bigger than what it replaced.
- On task C the subagent called the map in 1 of 3 runs; in the other two it started with `cd` and `grep`. In the groot arm two subagents started with `groot symbols`.
- Plain `groot` commands (`def`, `refs`, `outline`, `symbols`), from the saved streams: groot arm 23 calls in 3 of 9 runs, all on task C (the subagent); none on tasks A and B. Map arm 16 calls besides `groot map` (`refs` 7, `def` 7, `outline` 2) in 4 of 9 runs (task A 3/3, task C 1/3), mostly after the map. Plain arm 0. So on tasks without a symbol name agents mostly did not reach for `groot`; they did call the map.

**Provisional (see Judgement reset, 2026-12-04):** **Verdict by the rule** (fixed before the runs): build only if the map arm calls it on its own in at least 6 of 9 runs AND listing/skimming output or total tool output drops by 20% or more against the groot arm with no lower score. First condition: met (7 of 9, always as the first move of the agent). Second condition: not met (orientation output +58%, total tool output +9%, both rise; score 56 against 54). **Do not build `groot map` on this evidence.** This is a result for these tasks, this repo and this model, not a claim that a map has no value elsewhere.

**Provisional (see Judgement reset, 2026-12-04):** What this means: the S13 question ("would agents call it?") is answered yes in the shell form. The value question is answered no: on these tasks orientation costs 1-5k tokens per run and agents finish in 4-6 turns, so a 2-4k-token map adds more than it saves. In real sessions listing chains are about 4% of tool output; the bigger cost is whole-file reads in the middle of work, which is the `read-recheck` question (D9 item 4), not a map.

**Limits.**
- n = 3 per arm and task, one repo, one model. Scores (54, 56, 61 of 66) differ by a fact or two per run; the plain arm scoring highest is inside that noise.
- The bare copy has no `node_modules`; agents read code only, so it did not matter here.
- The tasks are short orientation questions; a long session that keeps coming back to many folders could use a map more than once. That is not measured.
- Part 1 is a heuristic: it splits shell commands without a full parser, matches edits to reads by the last two path segments, and counts a command mixed with a search as not orientation. It may undercount orientation that is mixed into other commands.
- The map's signatures come from source lines, not a parse: a multi-line type shows its first line only.
- The default budget (4,000) was not tuned; a smaller map (names only) would cost less but carry less.

---

## D9. v0.7 — groot in the shell, TypeScript and JavaScript only (planned 2026-12-04)

### Judgement reset (2026-12-04)

The owner decided on 2026-12-04: the verdicts about groot's value in this file rest on the wrong data and are withdrawn. The measured numbers stay.

Reasons:

- There is no real usage data of the `groot` shell command yet. The scanned sessions hold real work on several private projects (the baseline counts 9 projects and 64 sessions), but the command was not in use in any of that work: some sessions were the development of groot itself, some had an MCP-only setup, and the rest had no groot at all. So the "Usage scan baseline" shows how agents work without groot. It is not evidence about groot.
- The live probes were tiny and artificial: two or three tasks, two or three runs per arm, one model, one or two repos. They are anecdotes, not rates.
- The owner had already said that the A/B tasks were artificial and that they steered the product (see "Why" below).

Decision: no judgement on groot's value or direction before at least one full day of the owner's real development on a real project (not this repo), with `groot` on PATH and the instructions block loaded. Then the usage scan (`bun bench/usage-scan.ts --since …`) is compared with the baseline. That data is read with fresh eyes: a new session or a fresh agent that gets the raw counts, not the old conclusions.

How to read the rest of this file:

- Numbers in the spike sections are measurements. They stay.
- Every verdict, recommendation, "do not build", "dropped", "no gain", "dead end" or stop rule that rests on spikes S13-S18, on the A/B tasks of D7 and D8, or on the session scans of 2026-12-04 is provisional. It is not a decision. Such places carry the mark "**Provisional (see Judgement reset, 2026-12-04):**". The rule also holds where a mark is missing.
- Not provisional: bug fixes and their causes; latency and size measurements; facts about what the language servers and the clients can do (S11, the hook facts in S14); the TypeScript and JavaScript focus with Python and Java frozen; the shell command as the direction; "groot never picks among several matches"; and events (`lsp_fix_imports` was removed, `edit-diagnostics` was closed). The reason "no gain" given for those events is provisional.
- In the D9 rule "ideas are judged by … small checks on a private repo", the "small checks" half is withdrawn (marked in place): small checks give numbers, not verdicts.

Why: a scan of the user's real Claude Code sessions on 2026-12-04 (about 23,000 tool calls, three private projects, counts only) shows how agents really work. 82-91% of tool calls happen in subagents. Agents read with `cat` and `sed -n` and search with `rg` in the shell. The Read tool is 3-4% of calls and the Grep tool 0. Code shown through `cat` and `sed` is 16-25% of all tool output, and more than half of it is whole files. Searches for one symbol name are 12-16% of searches. Multi-file renames with `sed -i` happen 7-23 times per project. Type errors were rarely the reason a check failed.

- In this repo's own sessions, groot's MCP tools were called 0 times in the 55 sessions where the server was connected. In another project all 33 calls came from two sessions whose prompt named groot. No subagent ever called an MCP tool of groot.
- Spike S16: as a shell command, agents called `groot` on their own in 6 of 6 probe runs, with a short CLAUDE.md block. Cold calls take 0.2-0.8 s on TypeScript. Outputs are about 7-8 times smaller than `rg -n` and `cat`. Spike S15: Codex also searches and reads in the shell.
- A trial on a private repo of 45,000 lines (a tree-sitter map placed in context, 3 architecture questions, 4 setups, blind grading) showed no difference in turns, cost or answer quality. **Provisional (see Judgement reset, 2026-12-04):** Grep on a domain word was enough.
- The user's point (2026-12-04): the earlier A/B tasks were artificial (famous open-source repos, 3-12 turns, a name in the prompt), and the product was steered by them. Ideas were tested only as MCP tools that the agent must choose.

Rules for this build order:

- TypeScript and JavaScript only. Python and Java are frozen (not deleted): no new work, and their real-server tests run only by hand. This replaces the D7 and D8 language rules. (Removed on 2026-12-05 by the owner's decision: D10 item 7.)
- The command line is the one API (changed by `mcp-sync`, 2026-12-04). A new feature is a command; the MCP server takes the same command lines through its one `groot` tool and needs no change for it. Before: "new features go to the `groot` shell command; the MCP server stays as it is; no new MCP tools". This reopens the old line "the CLI is not planned" by the user's decision.
- Ideas are judged by the user's real sessions (the usage scan) and by small checks on a private repo, not by turns on small public tasks. Benchmarks stay for README claims and regressions. **Provisional (see Judgement reset, 2026-12-04):** the half "and by small checks on a private repo" is withdrawn: small probes are anecdotes and give numbers, not verdicts.
- Process as in D8: a small item or a spike is one branch and one pull request. Only item 3 gets the full process (OpenSpec change, build, review by a fresh agent). One short report per item.
- Dogfood: since 2026-12-04 the user has `groot` on their PATH (a link to the local build) and a short block in their global agent instructions. This is local setup, not in the repo.

Build order. `needs` shows the dependencies.

1. `ts-focus` (needs: —) — parallel tests. The Python and Java real-server tests leave the default `verify` and the normal CI, and run in a manual workflow. A README line on the TS/JS focus. **Done 2026-12-04, PR #76.**
2. `usage-scan` (needs: —) — the session scan as a script in the repo. It prints only counts: `groot` calls (shell and MCP), symbol-name searches with `rg` or `grep`, whole-file `cat` of code, renames with `sed`, per project and per period. The numbers of 2026-12-04 are the baseline. No project names or content go into the repo. **Done 2026-12-04: `bench/usage-scan.ts` (not shipped) with unit tests; the baseline is in "Usage scan baseline (2026-12-04)" above.**
3. `groot-shell` (needs: —; full process) — the product version of the command:
   - the five spike commands (`refs`, `def`, `outline`, `symbols`, `rename`) plus `groot mv` (move a file, imports updated);
   - ranked and limited lists for names with several matches (real code before tests);
   - the weak points from the review of PR #74: short flags read as names, two error lines on a missing file, the first-text-match fallback when a file is given without a line;
   - installation: `npm i -g groot-mcp` gives `groot-mcp` and `groot`;
   - the short instruction block shipped with the package;
   - a speed check on a large private TS repo.

   **Done 2026-12-04 (OpenSpec change `groot-shell`, PR #78).** User decisions on the proposal: groot never chooses among several matches, for any command (the ranked list, exit 2); plain JS without a config is a separate fix; the README gets a "Shell command" section after "Quick start"; the instruction block shows every command, one line per usage form (at most 350 tokens). Results:
   - Speed check (`bench/shell-speed.ts` on a large private TS repo: 449 TS/JS files in git, 301 outside tests; 5 runs per command, a new process each, medians): `--help` 0.03 s, `outline` 0.16 s, `symbols` 0.17 s, `refs` 0.19 s, `def` 0.18 s, `rename --dry-run` 0.21 s, `mv --dry-run` 0.27 s. Every median is far under the 2 s gate, so no daemon work. `mv --dry-run` exits 1 there on every file. Cause (found in review): with tsgo, `workspace/willRenameFiles` also returns an edit unrelated to the move, which shortens a relative import path (`../../../node_modules/x/…` to `../../x/…`) in a dependency's type file under `node_modules`, and `lsp_move_file` refuses any edit under `node_modules`. With `GROOT_TS_ENGINE=ts-ls` the same move works. So `lsp_move_file` (MCP too) refuses every move with tsgo in a repo that has such a dependency; a small fixture reproduces it. Not a shell problem; the fix is a separate item (`fix-move-dependency-edits`). **Fixed by `fix-move-dependency-edits` (2026-12-04):** tsgo rewrites every relative import it cannot resolve into a shorter form of the same path, in any file (project files too), on every move; ts-ls does not. The tsgo engine now names such edits (same path before and after), and `lsp_move_file` does not apply them and adds one note with the counts. A real dependency import of the moved file still refuses the move. On the same repo every `mv --dry-run` tried now passes, with the note `8 edits in 1 file not applied`.
   - Plain JavaScript: with a `jsconfig.json`, name lookup, refs and rename find every file (test fixture `plain-js`). Without any config, `refs` found the uses in 1 of 2 importing files, and `rename --dry-run` edited 2 of 3 files and listed the missed file as text mentions (not silent, but the code would break). The MCP tools have the same gap. The fix is `fix-plain-js-scope`, a separate item.
     **Fixed 2026-12-04 (OpenSpec change `fix-plain-js-scope`).** Cause, on both tsgo and ts-ls: with no config, the engine builds one inferred project from the open files and what they import, and there is no LSP way to add a file without opening it (no external-project API; a generated `jsconfig.json` would write into the user's project). Fix: the TS provider isolates every file when the root has no `tsconfig.json` or `jsconfig.json`; the dependents step then opens every file that uses the name, bounded by the open-file limit (48) instead of the 12-file cap when every file is isolated; the workspace warm-up opens the files that hold the query in that case. Test fixture `plain-js-bare` (ESM `.js`/`.mjs`/`.jsx`, CommonJS `.cjs`): refs, rename, name lookup complete on both engines. Roots with a config: unchanged, no golden moved. Limits: a name used in more than 48 files is not complete in one call (refs name the rest as `not searched`, rename is refused, no text rename); a default import under another local name is not opened for the declared name (rename stays correct). Cost on a generated 5,000-file root with no config: `groot refs` 1.1 s on tsgo and 1.7 s on ts-ls, complete, against 0.6 s and 1.0 s before with "no references found".
   - Bin name: no popular npm binary is called `groot` (the npm packages `groot` and `groot-cli` have no `bin`; there is no Homebrew formula). The name stays.
4. `read-recheck` (needs: 3) — a spike. Reading code is the largest cost in real sessions. Does `groot def` or `groot outline` replace `cat`, and what is missing? Candidates: several names in one call; "show the function at this line" for search hits and stack traces. **Provisional (see Judgement reset, 2026-12-04):** the verdict only; the counts stay. **Done 2026-12-04 (S17): no new reading helper. Most code is read as several whole files after `ls` or a domain-word search, with no symbol name known; `def`-shaped candidates replace 1-4% of read tokens; in 8 live runs with `groot` on PATH it was called 0 times. See "Spike S17 result" below.**
5. `map-recheck` (needs: 3) — a spike: `groot map <folder>`, the code map of S13 as a shell command. Build it only if agents call it.
   **Provisional (see Judgement reset, 2026-12-04):** the verdict only; the counts stay. **Done 2026-12-04 (S18): do not build. Agents called `groot map` on their own in 7 of 9 runs, as their first move, but the map's output was larger than the listing it replaced (orientation output +58%, total tool output +9% against the groot arm). Orientation runs are about 6% of tool output in real sessions. See "Spike S18 result" above.**
6. `dogfood-rescan` (needs: 2, 3, and at least one full day of the owner's real development on a real project, not this repo, with `groot` on PATH and the instructions block loaded) — run the usage scan on the new sessions (`bun bench/usage-scan.ts --since …`) and compare the counts with the baseline. The data is read with fresh eyes: a new session or a fresh agent that gets the raw counts, not the old conclusions. No verdict on value or direction before that (see "Judgement reset" above). **Open; moved on 2026-12-05 to D10 (now item 8):** the owner did not offer groot to agents in other projects yet, so the rescan comes after the D10 scope is built. The release (item 7) now comes before it; what comes after 0.7 is decided only after this item.
   Withdrawn 2026-12-04, the text as planned on 2026-12-04: ~~(needs: 2, 3, and a few days of the user's normal work) — run the usage scan on the new sessions and decide by the stop rule. If agents call `groot` and read less with `cat`, continue. If they ignore it, stop adding features and keep groot as a small tool for safe rename and move.~~
7. `release-v0-7` (needs: 6) — version 0.7.0: the `groot` command, `lsp_fix_imports` removed, Python and Java frozen, and a README note on the Codex approval setting from S15. Publishing on npm is the user's step.
   **Moved before item 6 by the user on 2026-12-04 ("continue and prepare for the publish"). Built 2026-12-04 (branch `release-v0-7`, PR #86, no OpenSpec change, as for 0.5.0 and 0.6.0).** Done: version 0.7.0; two fixes from the review of #83 (a cut list with one match says "at least 1 match"; with a per-project engine (ts-ls, vtsls) a name search that did not load every project counts as cut, so the shell lists with the "at least" header and runs nothing, `rename` too; the coverage comes from the warm-up, which knows how many projects it loaded); the README (shell command, the TS/JS focus, 10 tools, the Codex approval key, one S16 size line, the current tool schema of 1280 tokens); the release notes ("Release notes 0.7.0" below); a package check (`npm pack`, a global install into an empty prefix with npm and bun, `npx` and `bunx` of the tarball). Published on npm and tagged `v0.7.0` on 2026-12-05. Before the publish (2026-12-04, OpenSpec change `pre-publish-fixes`, PR #87, merged): with tsgo, a name search in a monorepo whose root config does not reference the packages saw only one package, so `groot rename <name>` could pick one of two declarations (0.6.0 had the same gap in `lsp_workspace_symbol`); the warm-up now opens, for tsgo, the first file that holds the query in each unloaded project (at most 16 per call, else the search is cut). Bench task 29 (151 → 147 refs) was the engine change of v0.6, not a regression: tsgo's definition names all overload declarations, which references leave out.
8. `read-helpers` (needs: 3) — two reading helpers in the `groot` command, by the user's go of 2026-12-04 against the S17 verdict ("small gains add up"; block tokens do not matter in sessions of 100-300k tokens): `groot at <file>:<line> […]`, the smallest named symbol around a line (S17 class c, about 4% of read tokens), and several names in one `groot def` (class d, about 0.5%). The rescan (item 6) shows whether agents use them. **Built 2026-12-04 (OpenSpec change `read-helpers`, PR #89, merged).** Measured (tsgo, a new process per call, 5 runs, medians; hono and typescript-eslint at the S1 SHAs):
   - Cold latency: hono `at` with one place 0.24 s, with five 0.30 s, `def` with three names 0.33 s; typescript-eslint 0.13 s, 0.13 s and 1.26 s (one of the three names is listed, exit 2).
   - Output tokens (o200k_base) for 5 real `rg -n` hits in hono, `at` against `sed -n` of a 60-line window around the hit and `cat` of the file: 457/421/4479, 182/399/5843, 97/452/2897, 484/465/1054, 262/239/522; total 1482 against 1976 and 14795. `at` is smaller than the window on 2 of the 5 hits and larger on 3 (by 19-36 tokens): it prints the whole symbol, which the window often cuts, and a big symbol costs more than the window. A review re-run on 5 other hits gave the same shape (1965 against 2265 and 9867; larger on 2 of 5) and cold latencies at or below the ones above.
9. `groot-grep` (needs: 3) — an experiment by the owner's go of 2026-12-04, before a day of real usage is measured: `groot grep <pattern> [path …]`, a text search inside groot where each hit in a TS/JS file is shown under its enclosing symbol (document symbols, the rule of `groot at`) with `(lines a-b)`; other files as plain lines; tests left out unless `--tests`; 50 hits per page; symbols for at most 100 files per call. **Built 2026-12-04 (OpenSpec change `groot-grep`, PR #92).** Measured 2026-12-04 (`bench/grep-speed.ts`; tsgo; a new process per call, 5 runs, medians; hono 589 files in git, typescript-eslint 7,482; `groot grep` with its defaults against `rg -n` of the same pattern; tokens o200k_base; "+ reads" is `rg -n` plus `sed -n` of a 60-line window around each of its first 5 hits; peak memory of the groot process tree with its language server):
   - Re-run by the review, after its fixes (search in a worker with a 10 s bound, files git keeps under `build/` counted in a note), same method; the columns are groot / `rg -n` time, then tokens of groot / `rg -n` / `rg -n | head -50` / `rg -n` + reads, then peak:
   - hono, rare (`getPathNoStrict`, 13 `rg` lines): 0.25 s / 0.014 s; 133 / 329 / 329 / 3,211; peak 298 MB.
   - hono, common (`basePath`, 124 lines): 0.19 s / 0.015 s; 911 / 3,118 / 1,151 / 5,761; peak 283 MB.
   - hono, very common (`const`, 10,926 lines): 0.15 s / 0.014 s; 1,057 / 248,862 / 1,113 / 251,057; peak 153 MB.
   - typescript-eslint, rare (`getTypeName`, 31 lines): 0.43 s / 0.16 s; 1,042 / 780 / 780 / 2,754; peak 239 MB.
   - typescript-eslint, common (`isTypeFlagSet`, 170 lines): 0.44 s / 0.16 s; 1,783 / 5,215 / 1,512 / 6,927; peak 222 MB.
   - typescript-eslint, very common (`const`, 21,790 lines): 2.21 s / 0.16 s; 1,892 / 636,417 / 1,236 / 638,981; peak 379 MB (its first page has hits in 36 files, most of them fixtures that no tsconfig owns, which tsgo loads as projects of their own). The builder measured 3.06 s and 1,003 MB for the same pattern; the review's three runs gave 2.13-2.21 s and 379-400 MB.
   - `groot grep --files` (no language server), very common pattern: about 0.09 s on hono, 0.35 s on typescript-eslint.
   - The numbers do not compare like with like: `groot` prints one page (50 hits, tests left out, with symbol headers and notes); `rg -n` prints every line, tests included; `rg -n | head -50` is the first 50 lines, tests included, without structure. The search in a worker adds about 20 ms per call.


10. `mcp-sync` (needs: 3, 8, 9; full process) — one API. **Done 2026-12-05 (OpenSpec change `mcp-sync`, archived as `2026-12-05-mcp-sync`, PR #91), by the owner's go of 2026-12-04.** See "One API (mcp-sync, 2026-12-04)" below.

Decided after the rescan, not planned now:

- A warm MCP server behind the command: the command talks to the running `groot-mcp` over a local socket (the user's idea). Only if calls on real repos take more than 1-2 s. It is needed for Java cold starts.

Decided before the rescan, by the owner on 2026-12-04 (`mcp-sync`):

- `groot check` is built: the errors and warnings of files, as a command for both transports.
- The future of the 10 MCP tools is answered: none stays as a tool. Every capability stays as a command, and the MCP server has one tool, `groot`, for all of them, plus `groot_status`.

### One API (mcp-sync, 2026-12-04)

The owner's decisions, 2026-12-04. The project is in early alpha: old contracts break freely, with no alias.

- **One API: the command line.** The `groot` shell command and the MCP server share one parser, one command set and one output text. The MCP server is a second way to send a command line.
- **One MCP tool, `groot`,** with one argument, `command`. It runs every command, the ones that write (`rename`, `mv`) included. There is no `groot_write` tool. `groot_status` is the second tool. Nothing else: no prompt, no resource, no skill file.
- **Every capability stays, as a command:** `def` (`--type`), `impl`, `at`, `grep`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv`, `instructions`.
- **One wording.** Hints are flags as typed; notes name commands; no text names a tool or an argument of the old API. A process that stays alive (the MCP server) may add one clause, `repeat the command …`, where a repeat really loads more.
- **Paths** are relative to the working directory, in arguments and in answers.
- **Budgets keep their difference:** the one-shot shell loads 100 projects, 100 dependent files and 200 open files per call; the MCP server 16, 12 and 50.
- **Version:** it ships inside 0.7.0. The two-API build of 0.7.0 was never published.
- Internal operation names (`lsp_references`, `symbol_brief`, …) stay in the code and in the capability specs; no agent sees them.

What this changes in the locked decisions is marked in place: §0 (addressing, tool surface), §1 (positioning, symbol addressing, `rename`, output paths, scope from D9), A2, A3, C4 and C5.

**Provisional (see Judgement reset, 2026-12-04):** "stays dropped" is not a decision. The removal of `lsp_fix_imports` and the closing of PR #72 are events. Stays dropped: `lsp_fix_imports`, the after-edit hook (S14), `edit-diagnostics` (PR #72).

### Release notes 0.7.0

One API (`mcp-sync`). The command line is the API of groot, in a shell and over MCP.

New:
- The `groot` shell command, installed next to `groot-mcp` by `npm i -g groot-mcp` (or `bun add -g groot-mcp`). It takes a symbol name, with no file or column. When a name has several matches, it prints one ready command per match and exits with code 2; it never picks one. When the name search was cut, it says "at least N" and runs nothing, so `rename` never works from an incomplete list.
- The commands: `def` (several names in one call, `--no-body`, `--type`), `impl`, `at`, `grep`, `refs`, `hover`, `brief`, `outline`, `symbols`, `check`, `rename`, `mv`, `instructions`. `groot --help` lists every flag.
- The MCP server takes the same command lines and returns the same text. It has two tools: `groot` (one argument, `command`; it runs every command, `rename` and `mv` included, so it is not marked read-only) and `groot_status`.
- One instructions block with two forms: `groot instructions` for a shell, `groot instructions --mcp` for the MCP tool. The server sends the MCP form as its `instructions`.
- Codex CLI works; `codex exec` needs `mcp_servers.groot.default_tools_approval_mode="approve"` (README). This approves writes too.

Changed:
- Printed paths are relative to the working directory (over MCP: the client's root).
- Hints are flags (`+3 more → --offset 20`, `--depth 2`, `--snippets`, `--dry-run`); notes name commands (`groot symbols`, `groot check`).

Fixed:
- A file move no longer fails with tsgo when the server also returns unrelated edits under `node_modules` (#82). The bug is in 0.6.0.
- References, rename and name lookup in JavaScript projects without a `tsconfig.json` or `jsconfig.json` find every file (#81).

Removed:
- The 10 typed MCP tools of 0.6.0, with no alias: `lsp_definition`, `lsp_references`, `lsp_hover`, `lsp_diagnostics`, `lsp_rename`, `lsp_move_file`, `lsp_workspace_symbol`, `lsp_fix_imports` (#73), `outline` and `symbol_brief`.
- The `occurrence` input (use `<file>:<line>:<col>`).
- The `groot_guide` prompt, the `groot://guide` resource, `skills/groot/SKILL.md` and `skills/groot/agent-instructions.md`.

Frozen:
- Python and Java stay at their 0.6 level: they still work, through the same commands, with no new features (#76).

Upgrade notes from 0.6.0:
- The MCP tools are now `groot` and `groot_status`. Allow-lists and instructions that name an old tool must be replaced. The old calls as commands: `lsp_references` → `refs`, `lsp_definition` → `def` (`--type`, or `impl` for implementations), `lsp_hover` → `hover`, `symbol_brief` → `brief`, `lsp_diagnostics` → `check`, `outline` → `outline`, `lsp_workspace_symbol` → `symbols`, `lsp_rename` → `rename`, `lsp_move_file` → `mv`.
- Symbols are addressed by name; a file and a line are needed only when groot lists several matches.
- Allowing the `groot` tool allows renames and moves. `--dry-run` previews.
- Use `groot instructions` or `groot instructions --mcp` in place of `SKILL.md`, the prompt and the resource.
- The package has a second bin, `groot`. A global install puts it on PATH next to `groot-mcp`.

### Release notes 0.8.0

groot 0.8.0 serves TypeScript and JavaScript, and reads the structure of CSS, HTML and JSON files. Everything since 0.7.0 (PRs #99-#110).

New:
- `groot status` in the shell: the language servers groot found for this project, and where from. It starts nothing (#99).
- `outline`, `at` and `grep` for `.css`, `.html`, `.htm`, `.json` and `.jsonc` files, with no language server (tree-sitter, three small grammar files in the package). `outline` lists rules, landmark elements and JSON keys; `at` and `grep` name the rule, element or key path around a hit. Every other command on these files says that groot reads only their structure (#104).
- `def` and `hover` at a place (`groot def card src/Card.tsx:9`) also ask the CSS Modules language server, when the project has `cssmodules-language-server` (in `node_modules/.bin` or on PATH) and the file imports a style file. groot never installs it. `GROOT_EXTRA_SERVERS=off` turns it off; `groot status` lists it (#106).
- `refs`, `brief`, `rename` and `mv` add a note when the name or path also appears in `.astro`, `.vue`, `.svelte`, `.mdx` or `.html` files that no server reads, for example `(also 1 text mention in 1 .vue file, not checked)`. These files are never edited (#100).
- `outline` of a TSX component shows its named handlers, hook values (`const [open, setOpen]`) and hook callbacks (`useEffect() callback`); components wrapped in `memo` or `forwardRef` show them too (#101).
- `hover` on an interface, or on a value whose type is one interface, lists the members (`4 members of TodoListProps`, up to 30; `N own members of X extends Y` when it extends another type) (#101, #110).
- `grep <folder>` works in a folder that the scan skips, for example `node_modules/<package>` (#100).
- `outline` and `at` on CSS, HTML and JSON add a `(parse errors near line N …)` note when the file does not parse (#110).

Changed (output or behaviour):
- Python and Java support is removed: the providers, their environment variables and the code for them. Their files get the "no provider" answer. The last version with them is 0.7.0 (#105).
- `grep` prints `-- other files --` before hits in files that are not TypeScript or JavaScript. It was `-- not TS/JS: text only --` (#104).
- When two servers answer `def` or `hover` at a place, each answer is labelled `[typescript]` or `[cssmodules]`. With one answer there is no label (#106).
- `impl` leaves out object literals without a name (`return {`, arguments, default values) and says how many it left out. This also holds for `impl <Type.method>` (#100, #110).
- `refs`, `brief` and `rename` of a local variable of a function no longer print the "text mentions" note (#110).
- One-shot shell calls stop the language server faster: they wait at most 250 ms for `shutdown` and 350 ms for exit, then kill it. The answer is already printed, and `rename` and `mv` have written their files by then. The MCP server keeps its longer limits (#109).
- `groot --help`, `groot instructions` and the MCP `instructions` mention CSS, HTML and JSON (#104).
- `groot status` shows an engine search that failed as `not found` with the reason (#110).

Fixed:
- A cold shell call on a large repo no longer waits 2 s after the answer when tsgo crashes while it shuts down; the wait ends when the process exits (#109).
- `grep` and `at` on minified or bundled JavaScript take milliseconds, not 20 s to 2 minutes. A file with a line over 50,000 characters still gets no symbols; `grep` shows its hits with a note (#103).
- `impl` no longer takes a `{` in a string, template, comment or regex for an object literal (#110).
- `symbols` labels are read around the name as a whole word (#110).

Upgrade notes:
- The package has a new runtime dependency, `web-tree-sitter`, and a `grammars/` folder with three `.wasm` files.
- A script that reads the `grep` separator line must use `-- other files --`.

### Release notes 0.14.0

Table and conditional tests in the outline (D11 item 9), 2026-12-27.

Changed:
- `outline` lists `test.each`, `it.for`, `describe.each`, `test.skipIf`, `runIf`, `todoIf` and `if`, on both TS engines: `5-14  test.each("doubles $a")`. The range is the whole call with its table. Before, these tests were missing, or shown as `function <function>`.
- `at` and `grep` name these tests the same way.
- A test title is cut at 300 characters, not 100.
- When the language server gives no ranges for such a test, `outline` ends with a note that names the lines.
- The bundled TypeScript 7 server is 7.1.2 (before: 7.0.2). A project with its own TypeScript 7 still uses that one.

How to move: nothing to do.

### Release notes 0.13.0

Small `check`, `def` and `grep` fixes (D11 item 8), 2026-12-17.

Changed:
- `groot check` takes any number of files (before: at most 20), so a shell glob works.
- The `check` answer ends with `(files that import these were not checked: after a change of an export, run the project's type check)`. The instructions line says `errors and warnings after an edit, not of importers`.
- Below TypeScript 7, `check` waits once per batch, not once per file: 20 files take about 2 s, not 11 s.
- `def --no-body` prints ` (lines a-b)` and the whole signature (at most 10 lines), not only the first line.
- `grep`: a hit in a one-line top-level statement of a TS/JS file is printed once, under `top level`.

How to move: nothing to do. A test that compares the whole `check` text sees one more line.

### Release notes 0.12.0

One rule for the reading commands with a name (D11 item 7), 2026-12-15.

Changed:
- `refs`, `impl` and `hover` take several names, each with an optional place, like `def` and `brief`: `groot refs FrameCounter hasFrameFlag`. Each name gets the answer of a call with that one name, in order, with one language server start. A failed name prints its error on stderr and the others are still answered (exit 1). Every flag applies to every name.
- `--offset` with several names is a usage error that names the command used (`groot refs <name> --offset N`).
- Only `rename` still says that it takes one name.
- `groot --help` shows the several-names form for `refs`, `impl` and `hover`.

How to move (**breaking**): a bare file name after a name of `refs`, `impl` or `hover` is now a second name, as in `def`. `groot refs load a.ts` answers for `load` and gives `no symbol named "a.ts"; …; for the file, write ./a.ts`. Write `./a.ts`, `src/a.ts` or `a.ts:<line>` for a place. The instructions block is unchanged.

### Release notes 0.11.0

Fixes from the first rescan of real use (D11 items 5 and 6), 2026-12-12.

Changed:
- `outline`: an entry of a symbol that spans several lines shows its range, `10-42  function load`, so an agent can read it with `sed -n` without a guess. One-line entries and names that share a line keep the line alone. This holds for TS, JS, CSS, HTML and JSON.
- `outline` of CSS: the group of more than 10 custom properties is `4-101  98 custom properties` (before: `98 custom properties (lines 4-101)`).
- `outline`: an arrow component with typed, destructured props, also with nested brackets or a parameter list over many lines, is labelled `function`, so its parameters, callbacks and plain locals are left out.
- `outline`: more than 10 properties right under a variable (`const styles = StyleSheet.create({…})`) are one entry, `733-795  24 properties`; `--depth` one larger lists them. Members of interfaces, classes and types are not grouped.
- `brief` takes several names, each with an optional place, like `def`.
- `refs`, `impl`, `hover` and `rename` with a second name say that they take one name (before: `file not found`).
- The instructions block names the `rg -n X a.ts`, then `sed -n` habit, and says that `outline` gives line ranges.

How to move: a script that reads `outline` lines must accept `<line>-<end>` before the entry. Paste the new instructions block (`groot instructions`).

### Release notes 0.10.1

One fix, 2026-12-10. The 0.10.0 tarball held `dist/cli.js`, the entry of the MCP server that was removed in 0.9.0. The package ships the whole `dist` folder, the build did not clean it, and an old build left the file in the maintainer's checkout. CI packs from a fresh checkout, so it was not seen.

Fixed:
- `bun run build` removes `dist` before it builds (the compile step is `build:js`), so a stale file cannot ship. A test (`test/pack.test.ts`) locks the packed file list.
- README: the line about the old package name names only `groot-mcp` and says nothing else.

How to move: nothing to do. Use 0.10.1 instead of 0.10.0.

### Release notes 0.10.0

The first release of `@apyrkh/groot`. It holds everything of 0.9.0, which was built but not published (the MCP server is removed, the package is renamed from `groot-mcp`, TypeScript and JavaScript only; see "Release notes 0.9.0"), plus the changes `trust-fixes` and `fit-habits`, 2026-12-10.

The idea: groot finds the place in code and gives exact line ranges. Read exactly those lines (`sed -n` is fine), not the whole file.

New:
- `groot at` in a symbol over 80 lines prints windows around the asked lines, with line numbers and `… lines a-b` gaps, instead of a cut that could hide the asked line. A window grows to hold a whole inner block (a local array, an object) of at most 80 lines.
- `groot outline` marks exported symbols (`export function a`, `export default class E`, `export function c as cc`) and lists re-exports as entries (`export * from "./button"`).
- `groot outline` takes several files (`groot outline src/*.ts`), with depth 1 and one budget of 300 entry lines; `--exports` shows only what each file exports (CommonJS exports are not read; such a file says so).
- `groot outline` of a test file lists `describe`, `it`, `test` and the hooks with their titles and ranges (`7-9  it("adds an item")`), at any depth. `at` and `grep` name a test the same way.
- `groot hover <name>` without a place first says where the name is (`name → file:line`).
- From `trust-fixes`: in a git worktree without its own install, a symbol is no longer listed twice (the worktree copy and the main checkout's copy); `refs` and `brief` also find the uses that bind to the main checkout's copy, and `rename` refuses with a reason. When the matches of a name are one top-level declaration and its same-named members, `def`, `refs`, `brief` and `hover` answer for the declaration and add one `also members:` line. `groot check` on a test file that only `tsconfig.test.json` includes checks it with that config (typescript-language-server), or says `not checked` (tsgo), instead of false errors. A body is cut only when more than 20 lines would be hidden. `grep` with `\|` and no hits says that `|` is the alternation. `--include`, `--exclude`, `-g` and `--glob` of `grep` get the groot way in the error.

Changed (output):
- `outline` prints `export` before exported top-level symbols; the servers' own entries on `export { … }` and `export default X;` lines are gone, so both engines print the same text.
- `outline` of test files lists test entries with ranges and no `function … callback` label.
- `grep` names the range of the symbol around a hit's symbol: `in method add (lines 9-13)`.
- `outline` of a folder is an error with a hint to pass its files.
- The instructions block is new: swaps that remove a guess, the line-range idea, every command, and facts (output is capped, tests are left out of `grep`, `;` chains commands).

How to move:
- From `groot-mcp` (0.8.1 or older): follow "How to move" of 0.9.0.
- Put the new block of `groot instructions` into your `AGENTS.md` or `CLAUDE.md` in place of the old one.

### Release notes 0.9.0

Built, not published (owner, 2026-12-10): 0.10.0 is the first published version, and it holds all of this.

groot is now one thing: the `groot` shell command. The MCP server is removed, and the package has a new name. Change `shell-only`, 2026-12-10.

Breaking:
- The MCP server is gone: the `groot-mcp` bin, the MCP tools `groot` and `groot_status`, and `groot instructions --mcp`. Use the `groot` shell command. `groot status` shows the language servers groot found.
- The package is `@apyrkh/groot` (it was `groot-mcp`). The command name is still `groot`. Every `groot-mcp` text that groot prints now says `groot`.
- The dependency `@modelcontextprotocol/sdk` is removed.

How to move:
- Remove the old package: `npm rm -g groot-mcp` (or `bun remove -g groot-mcp`), and install the new one: `npm i -g @apyrkh/groot` (or `bun add -g @apyrkh/groot`).
- Put the block of `groot instructions` into your `AGENTS.md` or `CLAUDE.md`.
- Remove the groot MCP entry from your agent (for Claude Code: `claude mcp remove groot`).

Not changed: the command name and every answer. Languages: TypeScript and JavaScript only for now; CSS, HTML and JSON keep their structure commands.

### Release notes 0.8.1

One fix after 0.8.0 (PR #115). The default install runs on Node and was not seen to hang; the hang was seen only with Bun as the runtime (`bunx --bun`, or the test suite), on a loaded machine.

Fixed:
- `refs`, `brief`, `rename` and `mv` could wait without end for the `git` child process that lists the files, when that process ended before groot was listening for its end. groot now sees that the process has already ended and starts it again, up to 3 times; its own time limit ends the wait. The same holds for the `ps` call behind the memory numbers of `groot_status` (#115).
- An error on the output pipe of that child process no longer can stop groot: it fails only that one read (#115).

### Spike S17 result (2026-12-04): agents read code to explore, not to look up a name; no reading helper to build

**Provisional (see Judgement reset, 2026-12-04):** the verdict in the heading and in this section. The numbers are measurements and stay.

Question: can `groot def` or `groot outline` replace the code that agents read with `cat`, `sed -n`, `head` and the Read tool, and what is missing? Scripts: `spikes/s17-read-classify.ts` (part 1, builds on `bench/usage-scan.ts`, unit tests in `test/bench/s17-read-classify.test.ts`), `spikes/s17-live.ts` (part 2; the task prompts and checks name files of the private repo, so they stay outside this repo). Raw counts: `spikes/results/s17-read-classify.json`, `spikes/results/s17-live.json`. Counts only; tokens are chars/4.

**Part 1: what agents read code for** (local transcripts before 2026-12-04T13:00:00Z, TS/JS files only, 47 sessions with reads). 3,312 read calls (3,000 shell, 312 Read tool) read 6,057 files, about 5.23M tokens.
- Shape, by call: several files in one command 1,355 calls, 3.00M (57%); one line range 1,457 calls, 1.33M (26%); one whole file 415 calls, 0.86M (17%); read piped into a filter 85 calls, 0.03M (1%). By file: whole files 48% of tokens, ranges 51%.
- File size (lines): up to 100: 24% of tokens; 101-300: 38%; 301-1,000: 26%; over 1,000: 2%; unknown (file gone) 10%.
- Range length, 3,729 range reads: up to 30 lines 938, 31-80 1,937, 81-200 726, over 200 104.
- Before the read (same agent, last 5 calls): nothing related 52% of tokens; `ls`/`find` 27%; a read of the same file 7%; a search hit in that file 13% (the range holds the hit line in 7%; the search was for a symbol name in 3%); an error or stack trace naming the file and line 1%.
- After the read (next 3 calls): a read of another file 71%; nothing 16%; an edit of the same file 10%; a test or type check 3%. The same agent edits the file later at all in 39%.
- Repeats: 51% of tokens are files already read earlier in the same session (main agent and subagents together); 3% are re-reads after the agent's own edit.
- Test files: 19% of tokens, source files 81%.

**Replaceable tokens, per candidate.** Each read gets one class, in this order: (e) if it is followed by an edit of the same file, is a filtered read, or the file has at most 100 lines; (d) a read in a several-file command after a symbol-name search; (a) a read after a symbol-name search hit in that file; (c) a read after a search hit or a trace line, when the range holds the line or the read is the whole file; (b) any other whole-file read; (e) a range read with no lead (already narrow). Assumptions: a `def` or "function at this line" answer is 270 tokens (S16 mean); an outline is 5% of the file (measured: 4.6% at full depth and 3.3% at depth 1, on 40 files over 100 lines of the private repo); after the outline the agent reads 30% of the file.
- (a) `groot def <name>` as it is: 62 reads, 0.06M tokens, saves about 0.04M (0.8%).
- (b) `groot outline` and then a range: 1,076 whole-file reads, 1.60M tokens, saves at most 1.04M (20%). This is an upper bound: it needs the agent to choose `outline` over `cat` when it explores, and to need only a third of the file.
- (c) a new `groot at <file>:<line>`: 358 reads, 0.31M tokens, saves about 0.22M (4.2%).
- (d) a new `groot def A B C`: 77 reads, 0.05M tokens, saves about 0.03M (0.5%).
- (e) nothing: 4,484 reads, 3.21M tokens (61%): read to edit, small files, ranges that are already narrow, filtered reads.
- Read to edit: if `def` replaced every read before an edit of a file over 100 lines, at most 0.23M more (4.3%). Is that safe? `groot def` prints the body lines as they are in the file, each with a 2-space prefix, and the header gives the exact span `(lines a-b)`. It is not exact text in three cases: trailing whitespace is trimmed, a line over 200 characters is cut with `…`, and a body over 60 lines is cut with a pointer. So an agent can build an exact `sed -n a,bp` from the header, and an exact Edit from the body of a short function after it drops the 2-space prefix.

**Part 2: live check** (a private TS repo of about 45,000 lines, a fresh copy per run; Claude Code 2.1.336, sonnet, effort medium, no MCP, Agent tool off). Arms: plain (no `groot` on PATH) and groot (a wrapper on PATH and the `groot instructions` block added to the copy's `CLAUDE.md`). Tasks: A, explain an error path through four layers and name the place to change (no symbol name in the prompt); B, fix a described security behavior (a planted one-line bug, its spec file taken out of the copy and put back for the check; no symbol name); C, add a small config option across schema, runtimes and docs (names only the new config key). Spend $2.18; task C got 2 runs per arm, not 3, to stay under the $2.50 cap.
- All 16 runs pass.
- Main negative finding: `groot` was called 0 times in the 8 groot runs (wrapper log), with the shipped instructions block in `CLAUDE.md`. Tasks A and B name no symbol, and C names only a config key, so the block's trigger ("when you know a symbol name") never fired. S16 had 6 of 6 probe runs call `groot` on tasks that named a symbol. The two results do not contradict each other and this spike cannot say why they differ: the task wording, the block text and the repo all differ, and the samples are small. In one run the agent printed the `CLAUDE.md` with the block, then still searched with Grep or `rg` on domain words and read with `cat` of several files.
- A: plain 8/10/10 turns, $0.121/$0.158/$0.183, code read 5.5k/7.3k/12.6k tokens; groot 6/10/13 turns, $0.131/$0.165/$0.167, 11.8k/11.7k/7.0k.
- B: plain 9/5/6 turns, $0.085/$0.047/$0.054, 4.2k/1.4k/1.4k; groot 6/6/5 turns, $0.049/$0.049/$0.047, 0.6k/1.4k/1.4k.
- C: plain 15/19 turns, $0.237/$0.250, 9.0k/8.3k; groot 20/15 turns, $0.254/$0.182, 6.3k/4.5k.
- Totals: plain $1.14, code read 49.6k of 78.3k tool-output tokens; groot $1.04, 44.7k of 71.3k. groot output 0. Since `groot` was never called, the arm difference is noise.
- The part 1 classifier on these 16 transcripts: 50 read calls, 23 of them several-file commands with 48% of the code tokens. The live runs read the way real sessions do.

**Provisional (see Judgement reset, 2026-12-04):** **Verdict per candidate.**
- (a) `groot def` as it is: nothing to build. It fits only reads after a symbol-name search, which are about 1% of read tokens, and it was not called.
- (b) `outline` and a range: not shown. It is the only large share, but it is an upper bound that needs a behavior change, and `outline` was not called in 8 runs (nor the code map in S13).
- (c) `groot at <file>:<line>`: do not build now. At most about 4% of read tokens, and agents did not call the existing commands in the same setting.
- (d) `groot def A B C`: do not build. About 0.5%.
- (e) nothing: the majority. 61% of read tokens cannot be replaced by a lookup by name. Half of all read tokens are repeat reads in the same session, mostly a subagent reading again what another agent read; that is not a groot problem.

**Provisional (see Judgement reset, 2026-12-04):** Why: agents read code to explore. A typical step is `ls` or a search on a domain word, then `cat` of two to four whole files. A command that needs a symbol name does not fit that step, and the shipped block says to use `groot` "when you know a symbol name".

**Limits.**
- n = 3, 3 and 2 runs per arm, one model (sonnet), one private repo, three tasks designed after reading its code.
- Part 1 rules are heuristics: the before and after windows (5 and 3 calls), path matching by suffix, a several-file command's tokens split evenly over its files, file sizes from today's disk when the transcript does not show them, edits by scripts found by keywords.
- Savings assume the agent uses the helper every time it fits. The live check shows it did not use the existing ones at all.

**Provisional (see Judgement reset, 2026-12-04):** Recommendation: no reading helper in the build order. Go on with `dogfood-rescan` (item 6): it shows whether agents call `groot` at all in normal work. `map-recheck` (item 5) is the only idea aimed at the main pattern (several whole files after `ls`), but S13 showed agents did not call a map; run it only if the rescan shows `groot` in use.

## D10. After v0.7 — groot for full-stack web on the JS/TS stack (agreed 2026-12-05)

The scope, the evidence and the reasons are in Part B. This is its build order. The owner agreed to the order on 2026-12-05; every item still needs its own proposal and the owner's "go" before any code.

Rules for this build order:

- The same as A8: one item is one OpenSpec change on a branch with the same name, through a pull request.
- If Part B changes, change this list in the same pull request.

Items:

1. `honest-answers` (needs: —) — say when an answer is incomplete, and fix what is wrong. `refs`, `brief`, `rename` and `mv` add a note when the name or the path also appears in files that no provider reads (`.astro`, `.vue`, `.svelte`, `.mdx`, `.html`). `impl` stops listing object literals. `grep` accepts a path under `node_modules`. The "no provider" message drops the frozen languages. (Part B, step 1.) **Done 2026-12-05 (OpenSpec change `honest-answers`, archived as `2026-12-05-honest-answers`, PR #100).**
2. `tsx-answers` (needs: —) — richer answers for TSX: `outline` of a component file shows inner handlers and hook calls; `hover` on a props type shows its members. Open points of step 2 are settled in the proposal. (Part B, step 2.) **Done 2026-12-05 (OpenSpec change `tsx-answers`, archived as `2026-12-05-tsx-answers`, PR #101).**
3. `shell-status` (needs: —) — `groot status` in the shell: which servers groot found for this project, and from where. (Part B, step 3.) **Done 2026-12-05 (OpenSpec change `shell-status`, archived as `2026-12-05-shell-status`, PR #99).**
4. `web-structure` (needs: 3) — structure for CSS, HTML and JSON files by tree-sitter: `outline`, and the enclosing rule or element for `at` and `grep`. The first item with a new dependency. (Part B, step 4.) **Done 2026-12-05 (OpenSpec change `web-structure`, archived as `2026-12-05-web-structure`, PR #104).**
5. `extra-server-spike` (needs: 3) — a spike: the CSS Modules server through a generic path. How good is a server with standard requests only, and how does groot combine several servers on one file without guessing? (Part B, step 5.) **Done 2026-12-05 (S19, OpenSpec change `extra-server-spike`, archived as `2026-12-05-extra-server-spike`, PR #102): build item 6 smaller. The requests a server declares give right answers, and answers of two servers can be shown merged by place with the server's name, nothing hidden. But "name + extensions + command" is not enough to start a server well, and LSP has no standard "ready" signal, so custom servers by config are not recommended now. See "Spike S19 result" below.**
6. `extra-servers` (needs: 5) — known extra servers only, as entries in code; the first one is CSS Modules. Found in the project's `node_modules/.bin`, then PATH; never bundled, never downloaded during a call. Asked together with the language server, only for `def` and `hover` at a place, only for requests in the server's capabilities; answers are merged by place and labelled by server when more than one answered. An extra server has a deadline with a kill, so it never breaks the TypeScript answer or slows it much. `groot status` lists extra servers: found, or not found with the install hint. An off switch is one env var. Not in the item (decided on 2026-12-05 after S19 by the product-owner agent, under the owner's go to finish D10 without stops; the owner can still change it): custom servers by config, `groot server install`, CSS variables, Tailwind. (Part B, step 6.) **Done 2026-12-05 (OpenSpec change `extra-servers`, archived as `2026-12-05-extra-servers`, PR #106): CSS Modules next to the TypeScript server for `def` and `hover` at a place given by the agent, only for a file with a style import; places merged and labelled by server; a CSS place prints its rule; deadline 1 s with a kill, and in the MCP server not asked again after 2 misses in a row; outside the server budget; `GROOT_EXTRA_SERVERS=off`; `groot status` lists it. Cost in the shell (node): +60 ms for `hover` and `def --no-body` at such a place, +110 ms for `def` with the CSS rule (the CSS parse); other calls and projects without the server unchanged.**
7. `remove-frozen-languages` (needs: —) — remove the frozen Python and Java support and what only they used (providers, dead generic hooks such as the ready signal and the "importing" state, tests, fixtures, the manual CI job, the `basedpyright` dev dependency, the Python and Java bench tasks and spikes), by the owner's decision on 2026-12-05: groot targets full-stack web on the JS/TS stack. The code stays in git history and the tag `v0.7.0`. Not in Part B. **Done 2026-12-05 (OpenSpec change `remove-frozen-languages`, archived as `2026-12-05-remove-frozen-languages`, PR #105).**
8. `dogfood-rescan` (needs: items 1-7 or the part of them the owner chooses, and at least one full day of the owner's real development on a real project, not this repo, with `groot` on PATH and the instructions block loaded for the main agent and for subagents) — moved from D9 item 6, with the same rule: run the usage scan on the new sessions (`bun bench/usage-scan.ts --since …`) and compare the counts with the baseline; the data is read with fresh eyes. No verdict on value or direction before that (see "Judgement reset" in D9). **Done 2026-12-10, closed by the usage scan (the counts below; the next scan is the D11 rescan).** Period 2026-12-05T17:23Z to 2026-12-10, one real usage project (the usage project), 436 transcripts, 98% of groot use in subagents. 860 groot shell commands against 3 MCP calls. Share of TS/JS navigation 11% (read-like 16%, search-like 5%, check-like 32%), per day from 18% down to 4%. Commands: `def` 42%, `outline` 29%, `grep` 14%, `refs` 6%, `check` 5%, `at` 3%; `brief`, `hover` and `impl` 0 calls. 109 "several matches" lists (14% of `def` names): 35 duplicates from a git worktree, 39 a declaration plus same-named members, 31 real ambiguity; after a list, 34 times the agent ran a suggested command and 47 times it fell back to hand reads. Same-file read after `outline`: 53%. `groot check` on test files gave only false errors in 9 of 36 calls. Speed: median 0.3 s per command, p90 1.1 s, no timeouts or crashes. These counts come from scratch scripts. The same period run again with `bench/usage-scan.ts` (task 1.9 of `d11-baseline`) gave: 869 groot shell commands (`def` 362, `check` 51); 108 lists (33 ran a suggested command, 42 read or searched by hand, 33 nothing related: the TS rule for "by hand" is stricter than the scratch "fell back"); share 11% (read-like 16%, search-like 5%, check-like 31%); same-file read after `outline` 53%; median 0.3 s and p90 1.0 s per command. The rescan compares with the TS script.

### Spike S19 result (2026-12-05): an extra server gives right answers for the requests it declares; build `extra-servers` smaller, without custom servers by config

Why: step 6 (`extra-servers`) wants known extra servers and custom servers by config. Two things were open: how good a server is that gets standard LSP requests only, and how groot shows the answers of two servers for one place without guessing.

Method: the script `spikes/s19-extra-server.ts` (raw data `spikes/results/s19-extra-server.json`, $0, no agent runs). It builds a scratch project (two TSX files, one CSS Module, one tokens CSS file, a `declare module "*.module.css"` line) and installs the servers into it. The servers run through groot's own client, core and tools: a generic provider made in the spike from "name + extensions + command", next to the unchanged TypeScript provider (tsgo 7.0.2). One spike-only tool sends a raw request, so every measure has the raw answer and the text groot prints today. `cssmodules-language-server` 1.5.2, `css-variables-language-server` 2.8.4, macOS arm64, Bun 1.4.6, times in one process (a new core and server per cold run), median of 5 (cost: of 10; the bad-server cells three runs each, the two long timeouts once). Context7 has no entry for the CSS Modules server; the start facts come from the package's own README and code (bin `cssmodules-language-server`, stdio with no arguments).

**Today (groot 0.7.0 in the shell, TypeScript only).** `groot def card src/Card.tsx:9` on `styles.card` answers `src/env.d.ts:2:20  const classes: …` and `groot hover` answers `string`: true for TypeScript, useless for the agent. `groot def styles.card` by name: "no symbol named". `groot check` is clean also for `styles.missing`.

**1. A server with standard requests only: CSS Modules.**
- Capabilities: definition, implementation, hover (and completion). No references, rename, document symbols, workspace symbols or diagnostics.
- Definition: `styles.card` works (the rule, `Card.module.css:2`); `styles.cardHeader` works (the `.card-header` rule); `styles["card-header"]` is empty (a gap of the server); `styles.missing` and a TypeScript name are empty, which is right; on the import path it gives the right file, but as a bare path where LSP wants a `file:` URI (groot's `def` printed it correctly anyway).
- Hover on `styles.card` works: the rule with its comment.
- References, rename, document symbols, diagnostics: not supported. These are "not available", not failures.
- Cost: first answer of a new process 66 ms (65-107), a warm answer 1-2 ms, 66 MB, stop 2 ms.
- So the answers are right for what the server declares: 4 of 5 definition places, hover, and no wrong target. The problems are in groot's layer around it:
  - **Readiness.** The server sends no progress and no diagnostics. With the TypeScript provider's numbers, groot's rule waits the whole cap: the first answer took 15,067 ms. With a zero cap it took 66 ms, and every answer then carries a false note ("the language server was still loading after 0.0 s").
  - **Capabilities are not checked everywhere.** `refs` and `brief` print the raw error `Unhandled method textDocument/references`; `rename` prints "rename refused by the server: Unhandled method textDocument/rename". Only `outline` and `symbols` say "no … support".
  - **`check` waits 30 s** ("the type check did not finish in 30 s") for a server that never sends diagnostics. Push diagnostics have no capability in LSP, so groot cannot know this from the server.

**2. Several servers on one file.** Seven places were asked from TypeScript and the CSS Modules server together (five `def`, two `hover`), and three ways to join the answers were scored: is the wanted target shown, how many other targets are shown (noise), how many answers of a server are hidden.
- A fixed priority, TypeScript first: right 3 of 7, hidden 3. It keeps today's wrong-looking answer.
- A fixed priority, the extra server first: right 6 of 7, noise 1, hidden 4, 264 characters in sum. The shortest, and right on these cases, because the hidden TypeScript answers here are the `declare module` line and `string`. But groot cannot know that a hidden answer is the useless one. This is picking.
- Every answer, labelled by server: right 6 of 7, hidden 0, noise 5, 523 characters.
- Merged by place, each place labelled with the servers that gave it: right 6 of 7, hidden 0, noise 5, 498 characters. One duplicate went away (both servers answer the import path with the CSS file).
- The seventh case is `styles.missing`: nothing is right there, and TypeScript still answers with the `declare module` line, as today.
- **Only the two labelled ways follow the owner's rule** (several matches are listed, never picked). Merged by place is the same answer with fewer lines. It costs about 33 characters more per place than the "extra first" guess.
- The package's README names the same problem for editors ("there can be races" between two servers) and its only advice is to switch one answer off by hand.
- **Name lookup.** An extra server has no workspace symbol search, so it can be asked only at a place (`groot def card src/Card.tsx:9`, or after `grep`). `groot def styles.card` cannot reach it.
- **Start cost and memory.** One cold `def`: TypeScript alone 30 ms, both servers in parallel 65 ms. So the extra server sets the time (+35 ms), inside the rule set before the run (at most +20% or +100 ms). Memory: tsgo 55 MB plus 63 MB. Stop: 2-3 ms in both arms.
- **Document sync.** Each server has its own open-document state in groot. After one line was added on disk to the TSX file and to the CSS file, between two calls of long-lived servers, both answered right (the CSS Modules answer moved from line 2 to line 3).
- **A bad extra server** (a fake server next to TypeScript; TypeScript itself answered in 33-173 ms in every run):
  - binary missing, or the process exits at start: no delay (the answer is out when TypeScript answers), with a one-line reason;
  - an answer after 3 s: the whole answer waits 3,037-3,046 ms;
  - no answer to `initialize`: 30,008 ms (the start timeout);
  - no answer to the request: 40,043 ms (the request timeout), and the stop takes 2 s more (the polite shutdown waits);
  - with a deadline of 1,000 ms for the extra server (the prototype): the TypeScript answer is out at 999-1,003 ms in all three slow cases, with a line that names the server that did not answer. The server that hangs on requests still costs 2 s at exit (2,002-2,008 ms), so a server that missed the deadline must be killed, not asked to shut down.
  - The healthy servers give their first right answer in 66 and 108 ms, so 1 s leaves room. Tailwind's server needed 1,454 ms and 484 MB in the earlier probe: it does not fit a one-call process.

**3. What a generic path needs in the code.** The spike's generic provider is about 50 lines. What it had to fill in, sorted:
- **Needed for any server, and a declaration can hold it:** name, file extensions, command and arguments, initialization options, the answer to `workspace/configuration`. Also a language id per file (`typescriptreact`, `css`): one shared table by extension is enough.
- **Language knowledge with a safe default:** root and project markers (the root of the main server), ignored folders (`node_modules`, `.git`), outline labels (the LSP kind), name characters, symbol rank, test-file rule, new-name check, import lines. All optional or simple today.
- **No default, so it degrades:**
  - readiness: no standard signal (see 1 and 4);
  - lookup by name: needs workspace symbols;
  - `check`: push diagnostics cannot be detected;
  - complete `refs` and `rename` across projects: the warm-up (`fileScope`, dependents) is TypeScript knowledge;
  - per-server repairs that engines carry today (`EngineSetup`: workspace symbol tricks, hover clean-up, start checks);
  - capabilities that a server registers after the start: groot answers `client/registerCapability` with null and reads capabilities only from `initialize` (Tailwind registers hover this way in the earlier probe; not run here).
- **The structure:** one file has one provider today (`ProviderRegistry.providerFor` takes the first that claims it) and a tool gets one server (`ctx.server(file)`). An extra server is not a second provider: it is a second server for the same file, asked only for position requests. A real path needs: a list of extra servers per file, the fan-out in `def` and `hover`, the merge in their formatters, a deadline with a kill, a capability check before every request, and `locate` for `groot status` (the spike's `locate` found both servers in the project's `node_modules/.bin` and reported a missing one with the places checked).

**4. A second server: CSS variables.** Definition and hover of `var(--brand)` work from a CSS file and from a string in TSX (to `tokens.css:2`, value `#0a7`); warm 1-2 ms, 79 MB, stop 2 ms. References, rename, symbols, diagnostics: not supported. But "standard requests only" does not hold for its start:
- it needs `--stdio`, and it needs an object as the `workspace/configuration` answer. With `null` it crashes; groot restarts it once, it crashes again and stays down.
- **It builds its index in the background and says nothing.** In 5 of 5 cold runs the first answer (after 85 ms) was empty; the same request was right 108 ms (107-138) after the start. The project has two CSS files; on a large project the gap is longer. An empty answer from a server that is still loading looks the same as "nothing there". In a one-call process every call is the first call.
- Under the TypeScript readiness numbers it waits 15,085 ms, as in 1.

**Answers.**
1. Good for the requests the server declares, and only for those. An extra server of this kind adds `def` and `hover` at a place; nothing else.
2. Ask every server that claims the file, in parallel; merge by place; label each place with its servers; a deadline for extra servers so the TypeScript answer is never held. A fixed priority is guessing.
3. A declaration can hold the start (command, arguments, options, configuration answer). It cannot hold "when is the server ready" or the repairs a server needs. That part is knowledge about one server, found by testing it.
4. No: the second server already needed two start facts and has a silent index. Two servers, two different shapes.

**Recommendation for item 6 (`extra-servers`): build smaller.**
- **Build:** extra servers as a small, separate idea next to providers. An extra server is asked together with the language's server, only for `def` and `hover` at a place, only for requests in its capabilities. Known servers only, each one an entry in the code with its tested facts; found in the project's `node_modules/.bin`, then PATH; never bundled, never downloaded. Start with one: CSS Modules (no index, 66 ms, 66 MB, right answers).
- **Wait with CSS variables** until the silent index has an answer (an entry could hold a settle time; that needs a larger project to measure). **Not Tailwind** in the shell (1.4 s, 484 MB, hover only).
- **Do not build now:** custom servers by config (`groot server add`, `groot server list`) and `groot server install`. Reasons: a line "name + extensions + command" was not enough for the second server tried; groot cannot know when an unknown server is ready, so its answers would be slow or silently empty; and nothing in the usage data asks for a server that is not on the known list.
- **The locked decision "No config file. Only env vars." can stay.** The known list needs no config. One env var is enough, for example `GROOT_EXTRA_SERVERS=off` (or a list of names). If custom servers are wanted later, the smallest config that works is, per server: name, extensions, command with arguments, and optional initialization options, configuration answer and settle time. One env var with JSON could hold it, but it is the same for every project of the user and hard to quote; a small file in the project root is the honest form. That is the point where the locked decision would change, and it needs a real case first.
- **Fixes this spike found, needed for any extra server:** a readiness setting "ready after `initialize`" with no "still loading" note; a capability check before `refs`, `brief` and `rename` (today: a raw `Unhandled method`); no `check` on a server without diagnostics; a kill after a missed deadline.

**Proposed shape for item 6.**
- Declaration (in code, one entry per known server): `{ name: "cssmodules", extensions: [".ts", ".tsx", ".js", ".jsx"], command: "cssmodules-language-server", args: [], requests: ["definition", "hover"] }`, plus the optional start facts above.
- Several answers: one list, merged by place, the servers' names on each place; the language's server first, then extra servers in the order of the list. Only when more than one server gave an answer; with one answer the output is as today.

  ```
  $ groot def card src/Card.tsx:9
  card → 2 places
    src/env.d.ts:2:20  [typescript]
      const classes: { readonly [key: string]: string };
    src/Card.module.css:2:2  [cssmodules]
      .card {
  ```

  `hover` prints each text under its server's name. A server that fails or misses the deadline (1 s) gives one line, for example `(cssmodules did not answer in 1 s: its answer is not included)`. A server that is not installed gives no line in answers.
- `groot status` gets a second block:

  ```
  extra servers (asked with the language's server, for def and hover):
    cssmodules  .ts .tsx .js .jsx · project · node_modules/.bin/cssmodules-language-server
    css-variables  not found (node_modules/.bin, PATH) · npm i -D css-variables-language-server
  ```

**Limits.**
- A tiny scratch project, two servers, macOS arm64, one process (no Node start time; the two arms differ only by the extra server).
- No agents were run, so this says nothing about value: whether an agent asks `groot def` on `styles.card` instead of `rg '\.card' Card.module.css` is a question for the item itself. The usage data is thin here (5 projects of the owner use CSS Modules; styling is mostly Tailwind classes in TSX).
- Combining `refs` or `rename` of two servers was not tested: neither server has them. The proposal keeps both on the language's server.
- Tailwind, SCSS and dynamic capability registration were not run. The deadline of 1 s is the prototype's number, not a tuned one.
- Single slow runs happen and are not explained: in the bad-server phase TypeScript once took 173 ms against a usual 33-90 ms, and one stop of 21 deadline runs took 1.0 s.
- The verdict rules were set before the first run (see `design.md` of the change).

Recommendation: build `extra-servers` smaller, as above; the config file and the install command leave the item. Decided on 2026-12-05 by the product-owner agent, under the owner's go to finish D10 without stops; the owner can still change it.

## D11. After D10 — one shell product, then fixes from real use (agreed 2026-12-10)

The evidence is the usage scan of 2026-12-10 (see D10 item 8): agents call groot in the shell (860 commands against 3 MCP calls), groot covers about 11% of TS/JS navigation and the share fell from 18% to about 4%, and the fallbacks to `cat`, `sed` and `rg` have concrete causes. Speed is fine (median 0.3 s, no crashes), so no daemon.

The owner's decisions of 2026-12-10:

- Remove the MCP server, and rename the package to `@apyrkh/groot` (repo `apyrkh/groot`, command `groot` unchanged). The edits to the locked rows in §1 were marked in place as planned; they are final since `shell-only` (built 2026-12-10).
- "Declaration first": when the matches are one top-level declaration and the rest are only members, groot answers with the declaration. This narrows "groot never picks among several matches" in §1 (Symbol addressing). Two top-level matches stay a list.
- The order below.
- The guiding idea (2026-12-10, with `fit-habits`): `sed` and `rg` are not the enemy. groot is for navigation: it finds the place and gives exact line ranges, and the agent may then read exactly those lines with `sed -n`, or search in one file with `rg`. What groot removes is the guess: a whole-file `cat` to find one function, `rg -A20` with a guessed length, `rg Name` that matches text and not the symbol, and listing exports and tests by hand.

Goal: one clear product (a shell command for agents), fewer reasons to fall back, and numbers to check it: share of navigation, fallback rate after a list, re-reads after `outline`.

Rules for this build order:

- The same as A8: one item is one OpenSpec change on a branch with the same name, one pull request.
- If Part B changes, change this list in the same pull request.
- No private project name, local path or email goes into the repo.
- If `check` with the test config (item 3) has no clean way, it ships with the fallback line and does not block the rest.

Items:

1. `d11-baseline` (needs: —) — keep the evidence and write the plan. `bench/usage-scan.ts` counts per command (calls, calls piped into `head`, `tail`, `rg` or `grep`, calls with `2>/dev/null`), the share of TS/JS navigation (read-like, search-like, check-like, in total and per day), "several matches" lists and what the next calls do, same-file reads after a groot call, and the duration of groot-only calls; `--project` accepts the old and the new folder name. This file: D11, D10 item 8 closed, the §1 edits marked as planned. Bench and docs only. Done when: the scan prints these counts and nothing else (no paths, prompts or project names); the same period run through it matches the baseline in D10 item 8 within a few units; the docs name D11 as the current build order.
2. `shell-only` (needs: 1) — one product, released as 0.9.0. **Built 2026-12-10 (OpenSpec change `shell-only`); not published: the owner decided on 2026-12-10 that 0.10.0 (after items 3 and 4) is the first published version, so the owner's steps below apply to 0.10.0.** As built, two points differ from the plan below (see the change's design): `SERVER_LOAD` stays with the other long-lived code for the later cleanup, and `bench/latency.ts` was deleted, not ported (`bench/shell-speed.ts` measures the shell).
   - Remove the MCP front end: `src/cli.ts`, `src/mcp/`, `src/shell/split.ts`, `src/core/present.ts`, the MCP form in `src/guide.ts`, the `--mcp` flag, `SERVER_LOAD` in `src/core/budget.ts`, `skills/groot/mcp-instructions.md`, `.mcp.json`, the `groot-mcp` bin and the `@modelcontextprotocol/sdk` dependency; their tests (`test/mcp/`, `test/e2e.test.ts`, the SDK cases in the lint and architecture tests). In `bench/`, move what the shell still needs out of `bench/client.ts`, port `latency.ts` and `tokens.ts` to the shell runner, and delete what only measures MCP. In `CLAUDE.md`, the dogfood block becomes the shell form and the "stdout only for JSON-RPC" rule goes. `src/core/registry.ts` stays; the long-lived branches (`oneShot` flags, idle and evict logic) go in a later cleanup.
   - Rename the package to `@apyrkh/groot` (repo `apyrkh/groot`, command `groot`). Change: `package.json`, `README.md`, `CLAUDE.md` title, the few lines in `src/` that carry the name (log prefix, client info, reinstall messages, the first line of `groot status`), the status goldens, `bench/` (the smoke-install tarball is `apyrkh-groot-*.tgz`), `openspec/specs/`, `docs/`, `.claude/skills/dev*`. Leave as history: archived changes, old release notes, `spikes/`, `bench/results/`. The repo is renamed on GitHub right before this pull request; old links redirect.
   - Rewrite the §1 rows marked "planned, from `shell-only`" as done. Version 0.9.0 and release notes.
   - Done when: `rg -i "modelcontextprotocol|mcp" src test package.json` shows only history notes; `groot def`, `refs`, `check`, `grep` and `outline` work on this repo from `dist/groot.js`; `bench/smoke-install.sh` passes with the new tarball.
   - The owner's steps: `npm login`, then `npm publish --access public` (the scope `@apyrkh` is the owner's; if the publish is refused, the fallback name is `groot-nav`); after 0.9.0 works from an empty folder, `npm deprecate groot-mcp "Renamed to @apyrkh/groot"`; `bun remove -g groot-mcp && bun add -g @apyrkh/groot`; last, with no Claude session open, rename the local folder and move the Claude project folder to the new name, so memory and history stay. After the publish, `npx -y @apyrkh/groot --version` and `bunx @apyrkh/groot --version` work from an empty folder.
3. `trust-fixes` (needs: 2) — fewer false and doubled answers. Four parts. **Built 2026-12-10 (OpenSpec change `trust-fixes`, PR #121); released in 0.10.0.**
   - `same-symbol-once`: from a git worktree, a workspace-package symbol is listed twice (the worktree file and `../../…` in the main checkout). Reproduce it in a fixture (a worktree without its own `node_modules`), then in `resolveName` drop a candidate outside the workspace root when the same relative file and line exist inside it.
   - `declaration-first`: when the matches are exactly one top-level declaration and the rest are members with the same name, answer the declaration and add one note line with the members and their ready commands. Evidence: agents picked the declaration 14 of 14 times.
   - `check-test-config`: a test file owned only by a sibling `tsconfig.test.json` gets false errors. Find the owner with the existing helpers (`isolatedTsDirs`, `compile().owns`) and make each engine use that config. Fallback if that is not possible: one honest line instead of the false errors.
   - `small-traps`: the body is cut only when more than about 20 lines would be hidden; `grep` with `\|` and no hits says that `|` is the alternation here; known foreign flags (`--include`, `--exclude`, `-g`, `--glob`, `--no-tests`, `def --body`) get an answer with the groot way, not only "unknown flag".
   - Done when: each part has a fixture that fails before and passes after (worktree duplicate, function plus property, separate test tsconfig, `\|` pattern, 65-line body).
4. `fit-habits` (needs: 3) — fit groot to how agents really work, released as 0.10.0. **Built 2026-12-10 (OpenSpec change `fit-habits`); npm publish is the owner's step (the steps of item 2).** As built (see the change's design): no folder form for `outline` (owner), and a line-range audit of every reading command.
   - `at-window`: when the enclosing symbol is longer than the body cap, print its header line and a window around the asked line. Evidence: about 1,560 `sed -n` windows against 25 `at` calls.
   - `outline-exports`: mark exported symbols; accept several files (owner, 2026-12-10: no folder form; a shell glob gives the files).
   - `outline-tests`: for test files, list `describe` and `test` titles with line numbers. The proposal picks the way (the language server does not list calls; a TS grammar for tree-sitter is the heavy option).
   - `instructions-v2`: an instructions block that follows the guiding idea, with swaps that remove a guess (a whole-file `cat` becomes `groot outline`, then a read of the named lines; `rg -n X -A20 file` becomes `groot def X`; `rg "^export" file` becomes `groot outline file --exports`; listing tests becomes `groot outline x.test.ts`; `rg Name src` for uses becomes `groot refs Name`), one line with the idea (every answer has line ranges: read exactly those lines, not the whole file), "output is already capped, no `| head`", "tests are left out of `grep` unless `--tests`", and `;` to chain commands. No swap for `sed -n` range reads. Changed by the owner on 2026-12-10: every command stays in the block, also `brief`, `hover` and `impl` (before: they leave the block), and the block stays about the same size, within its budget (before: shorter). Then the groot block in the owner's global `CLAUDE.md` is updated (it stays out of the dotfiles repo).
   - `line-ranges`: every reading command gives `file:line` or a line range that an agent can pass to `sed -n`.
   - Version 0.10.0 and release notes.
   - Done when: each part has a test or a golden that locks it; `FORCE_COLOR=1 bun run verify` is green; the instructions block is within its budget and a test compares it with the committed files.
5. `rescan` (needs: 4 published, and at least 3 working days of real use with the new version) — no change, a scan run: `bun bench/usage-scan.ts --since …` on the new sessions, with the same rules as the baseline. Compare with the baseline in D10 item 8 (TS script): share of navigation 11%, "several matches" lists after which the agent fell back to hand reads (47 of 109 in the scratch scan; 42 by hand and 33 nothing related of 108 in the TS script), same-file read after `outline` 53%. Done when: the numbers are written here and the next order is planned from them, including the cleanup of long-lived code.
   - **First run, 2026-12-12** (sessions from 2026-12-10T21:57Z to 2026-12-12, groot 0.10.x, one usage project, 56 agents, 1,804 tool calls). It showed where answers made agents guess or fall back to `rg`, `sed` and `cat`: `outline` gave only start lines, and in about 8 cases agents guessed the end of a symbol and read overlapping `sed` ranges; `outline` of `.tsx` files was noisy (105 entries for an 803-line component file, 170 for another; one agent cut it with `| head -40`, two switched to `--exports`), because an arrow component with typed, destructured props was not seen as a function and a style object listed every key; `groot brief A B` answered only `file not found: B`; the most common habit is `rg -n X file`, then `sed -n a,bp file` (about 360 of 518 range reads start near a line that an earlier `rg` printed). These fixes are item 6. The full comparison with the baseline waits for more days of use.
6. `usage-fixes` (needs: the first run of item 5) — the fixes from that run, released as 0.11.0. **Built 2026-12-12 (OpenSpec change `usage-fixes`); npm publish is the owner's step.** `outline` prints `<line>-<end>` for a multi-line symbol; a `const` whose value is a function with a long or nested parameter list is labelled `function`; more than 10 properties under a variable are one entry; `brief` takes several names; `refs`, `impl`, `hover` and `rename` say they take one name; the instructions name the `rg -n`, then `sed -n` habit.
7. `several-names` (needs: 6; added 2026-12-15 by the owner) — `refs`, `impl` and `hover` take several names, read as `def` reads them; only `rename` stays one name. Released as 0.12.0. Evidence: in a sprint of the second usage project (2026-12-14 to 2026-12-15) the one failed groot call was `groot refs FrameCounter hasFrameFlag`; `def` and `brief` already take several names, so the agent expected the same form. The owner chose one rule for every reading command with a name. **Built 2026-12-15 (OpenSpec change `several-names`); npm publish is the owner's step.**
   - Done when: each scenario of "Several names in refs, impl and hover" has a shell test; the `def` and `brief` tests pass unchanged; `bun run verify` is green.
8. `check-fixes` (needs: 7; added 2026-12-17 by the owner) — small fixes from the second usage project on 0.12.0, released as 0.13.0. Evidence: 7 `check` calls failed on the limit of 20 files, all from shell globs; `check` said clean, then `tsc` found errors in test files that import the checked file. `check` takes any number of files and waits once per batch (20 files below TypeScript 7: 11 s before, about 2 s after); its answer ends with a note that importers were not checked (groot does not copy `tsc`: a first version that checked importers was dropped by the owner, see the change's design); `def --no-body` gives the line range and the whole signature; `grep` prints a one-line top-level statement once. **Built 2026-12-17 (OpenSpec change `check-fixes`); npm publish is the owner's step.**
9. `test-each-outline` (needs: 8; added 2026-12-27 by the owner) — table and conditional tests in the outline, released as 0.14.0. Evidence: in a usage project on 0.13.0, `outline` of a test file hid 3 of its 7 tests, all `test.each`, with no note; the project has about 250 such calls, and 15% of its plain titles are cut at 100 characters. `outline`, `at` and `grep` name `test.each`, `describe.each`, `skipIf` and the like, with the range of the whole call; titles are cut at 300 characters. **Built 2026-12-27 (OpenSpec change `test-each-outline`); npm publish is the owner's step.**
   - Done when: each scenario of "Test calls in the outline" has a test on both engines; `bun run verify` is green.

Not in D11: a daemon, a `-C <dir>` flag, support for `node_modules` sources, Markdown or i18n tables, a change of the command name.


---

# PART B — Roadmap after v0.7: groot for full-stack web on the JS/TS stack (proposed 2026-12-05, not locked)

This part replaces the earlier "Future Vision" (v0.2 to v1.0+ ideas and the gated note on a shared daemon) and the list "Ideas under consideration" in D9. Both were removed on 2026-12-05 and are in the git history. Older parts still refer to "the gated note in Part B"; that note is gone, and spike S16 (D8) found that no daemon is needed.

**D11 (2026-12-10) replaces what is left of this order.** D10 built steps 1-6. The usage scan of 2026-12-10 closed the usage day (D10 item 8) and gave the next order: D11. "Candidates" and "Not planned now" stay as they are.

**Status: a proposed order with its evidence. Not locked.** The build order for it is D10. Each step still gets its own proposal and the owner's "go". The real-usage day and the rescan (D10 item 8) come after the scope is built and can change what follows.

## Goal

Make groot ready for full-stack web work on the JS/TS stack: TypeScript, TSX, and the CSS, HTML and JSON files around them.

## The view

groot is a layer on top of standard LSP. A language server answers small editor questions: one position, one request, raw data. groot composes standard requests into one answer shaped for a model (`brief` already does this). Where a server does not support a request, the answer is "not available for this language". Where no server has the structure of a file, a parser (tree-sitter) gives it.

## Evidence (2026-12-05)

- **Three models** (Gemini, ChatGPT, Fable) got one prompt: "you are a coding agent; where do you waste tool calls, and which `groot` command would help?" None saw the project or the other answers. The raw answers are kept by the owner, outside the repo.
- **A fact-check** of the 18 ideas on groot 0.7.0: what groot does today, which request has the data (probed on typescript-language-server 6.1.0 and tsgo 7.0.2), what this project tried before.
- **Two scans of the owner's session logs** (2026-11-03 to 2026-12-05, without this repo): 35 TS/JS sessions with 13,267 tool calls, and the web part of 50 sessions. groot was not offered to agents in those projects, so the scans show work without groot. One project has about 80% of the calls. Patterns are rough regex proxies; sizes are characters of tool results.
- **A probe of ten web language servers** on a scratch project (CSS, HTML, JSON, CSS Modules, CSS variables, Tailwind, Astro, emmet, biome, GraphQL).
- **A tree-sitter discovery** with measurements.
- **groot 0.7.0 run on three real web projects** of the owner.

The models' own frequency claims are not used. Earlier results of this project stay provisional (see "Judgement reset").

## What agents do today

- **Subagents do the work:** 85% of the calls, almost all through the shell (`cat`, `sed`, `rg`); 0 calls of the Grep and Glob tools.
- **Reading and searching are the cost:** reading is 49% of the returned text, searching 27%, all verification (typecheck, lint, tests) about 3%.
- **Agents already work with care:** 59% of TS/JS reads are ranged, tests name their files in 72% of runs, a failed typecheck has a median of 2 errors.
- **The largest pattern that only a language server answers** is "which matches of this name are the same symbol": 1,192 identifier searches, 24% followed by a read of a hit file, 20% by another search for the same name. `def`, `refs`, `brief`, `at` and `grep` already answer it.
- **Re-reads across agents:** 39% of read text is a file that another agent of the same session already read. This is orchestration, not a missing command.
- **The web layer is TSX:** 923 calls touch TSX, 161 HTML, 46 CSS. Styling is Tailwind classes inside TSX (7 projects, all Tailwind 4); CSS files had 7 edit calls in a month. TSX goes with TS (412 chains), rarely with CSS (27).
- **After a TSX edit the browser is the second check:** 70 of 114 edit bursts; browser automation is 22% of all calls. This is runtime, outside a language server.

## What the servers can do

- **groot on TSX works today:** `def`, `refs`, `brief`, `grep` and `rename --dry-run` gave correct answers for components and hooks in 0.1-0.4 s; counts matched `rg`.
- **The standard CSS and HTML servers know little:** the CSS server knows one file at a time; the HTML server has no link from a class or an id to a rule and reports no HTML errors. Both give the structure of a file.
- **No server links a `className` string to a global CSS rule.** It is a text match.
- **Three links have a server:** `styles.x` to its CSS Module rule; a CSS variable to its definition across files; `.astro` and `.ts` in both directions. Tailwind's server gives the generated CSS of a utility by hover only.
- **tsgo cannot load plugins yet** (TypeScript 7.0 has no plugin API; a new one is expected in 7.1), so the default engine knows nothing about CSS Modules or Astro.
- **tree-sitter:** about 3.6 MB for JS, TS and TSX and about 0.4 MB for CSS, HTML or JSON each; no compile step; ran on Node 22, Node 24 and Bun. It knows syntax, not meaning. It gives no speed gain for TypeScript (`outline` takes 0.11 s on tsgo) and recovers worse than the TypeScript parser on broken code. The ready-made queries are thin, so groot would own one query per language.

## The order

**Step 1. Say when the answer is incomplete, and fix what is wrong.** No new dependency.

- `refs`, `brief`, `rename` and `mv` add a note when the name or the path also appears in files that no provider reads (`.astro`, `.vue`, `.svelte`, `.mdx`, `.html`): "also N text mentions in M files, not checked". Found in an Astro project: `refs` said 2 refs in 1 file for a name used in 8 `.astro` files; `rename --dry-run` showed 1 edit and no warning; `mv --dry-run` updated 2 of 4 importers.
- `impl <interface>` lists object literals (`return {`) as implementations, tests included.
- `grep` refuses a path under `node_modules`; `def`, `outline` and `refs` accept it.
- The "no provider" message lists `.py`, `.pyi` and `.java`, which are frozen.

**Step 2. Richer answers for TSX.** Standard requests only.

- `outline` of a component file: a 568-line file gives 6 lines; hook calls (40 in one file) and inner handlers (11) are not shown, also with `--depth 3`, though the servers return a component's inner functions.
- Props: `hover` on a named props interface prints only its name. A composition can add the members (go to the type, list its members). The same composition is the standard part of "expanded type", which all three models asked for.
- Open: a page that nothing imports (`refs` on a Next.js default-exported page says "no references found"); the JSX element as context for `at` and `grep`.

**Step 3. `groot status` in the shell.** Which servers groot found for this project, and from where. The MCP server has `groot_status`; the shell had nothing. Built as the change `shell-status`: the command only resolves (it starts no server), prints one line per engine (found: role, TypeScript version, source, path; missing: places checked and how to get it), and `groot_status` prints the same block after its running servers. In `--help`, not in the instructions block.

**Step 4. Structure for CSS, HTML and JSON files, by tree-sitter.** Today `outline`, `at` and `check` answer "no provider" there and `grep` shows hits without context.

- `outline`: rules and at-rules; elements with id and classes; keys.
- The enclosing rule or element for `at` and for `grep` hits. With it, `grep <class>` shows both sides of the `className` to CSS link with their context.
- Decided against the standard servers for this step: one 93 MB package, last published in 2024-05, that adds little beyond structure.

Built as the change `web-structure`: a new kind of language, "structure only" (a `StructureProvider`: groot's own parse, no server). `web-tree-sitter` 0.27.2 (WASM, no install script) loads only on the first such file; the three grammar `.wasm` files (153 KB) ship in `grammars/`, copied from the npm grammar packages because those run `node-gyp-build` on install. `.css`, `.html`/`.htm`, `.json`/`.jsonc` get `outline` (CSS rules, at-rules as parents, custom properties; HTML landmarks and elements with an id as `tag#id.class`; JSON keys, `[i]` for objects in arrays), `at` and `grep` context (JSON as key paths, `compilerOptions.paths["@/*"]`). Every other command says `not available for .css files: groot reads only their structure (outline, at, grep)`. No structure over 2 MB or for a minified file. `groot status` lists the three as structure only. A TS call does not load the parser (outline time unchanged, about 0.11 s on node).

**Step 5. Spike: one extra server through a generic path.** CSS Modules is the smallest (3.8 MB, 97 ms; `def` and `hover` on `styles.x`; 5 of the owner's projects use CSS Modules). Questions for the spike:

- How good are the answers of a server that gets standard requests only, with no tuning per language?
- How does groot combine several servers on one file without guessing? For `def styles.card`, tsgo answers with a type file and the CSS Modules server with the rule.

Done as spike S19 (2026-12-05, see "Spike S19 result" in D10): right answers for the requests a server declares; answers of several servers merged by place and labelled; the recommendation is to build step 6 smaller (known servers only, no config file, no install command). Decided on 2026-12-05 by the product-owner agent, under the owner's go to finish D10 without stops; the owner can still change it.

**Step 6. Extra servers, known ones only.** Smaller than first planned, decided on 2026-12-05 after S19 by the product-owner agent, under the owner's go to finish D10 without stops; the owner can still change it.

- Known extra servers are entries in code; the first one is CSS Modules. Found in the project's `node_modules/.bin`, then PATH; never bundled, never downloaded during a call.
- Asked together with the language server, only for `def` and `hover` at a place, only for requests in the server's capabilities. Answers are merged by place and labelled by server when more than one server answered; nothing is picked or hidden.
- A deadline with a kill for an extra server: it must never break the TypeScript answer or slow it much.
- `groot status` lists extra servers: found, or not found with the install hint.
- The locked decision "No config file. Only env vars." (§1) does not change. An off switch is one env var.
- Not in the item: custom servers by config (`groot server add`, `groot server list`), `groot server install`, CSS variables (silent index: first answers are empty) and Tailwind (too heavy for a one-call shell). They return only with a real case.

## Candidates without a place in the order yet

- **Call tree with depth** (`callers <name> --depth N`): the standard callers request, repeated per level; both engines answered two levels. Named by all three models. `brief` shows one level today. Logs: 72 searches shaped `name(`.
- **`ctx <name>`**: a function body, then definition and hover for each name used in it. One model's first choice. Many requests per call.
- **Library symbol by name**: `def` and `outline` reach `.d.ts` files with a file place; by name the standard symbol search returns no dependency symbols. Logs: 47 searches into `node_modules`.
- **Add a missing import** (compiler quick fixes): standard code actions. `lsp_fix_imports` was built and removed in 0.7 (same pass rate and cost in the A/B task; tsgo's edits were not usable on a TypeScript 6 project).
- **Server results labelled by tree-sitter**: `calls <name>` (call sites grouped by argument shape), marks on references (write, call, import, type position), `cases <Type>`, `exports <file>`. Possible after step 4 brings the parser in. Rare in the logs (26 to 224 searches). Today `refs <name> --snippets` prints the source line of every use.
- **CSS variables and Tailwind hover** as extra servers, custom servers by config, and `groot server install`: only with a real case, after step 6.

## Not planned now

- **An existing tool does it:** `unused` (`knip`), `tests <name>` (`vitest related`, `jest --findRelatedTests`), `diff` (`git`, `difftastic`), `workspace` (`package.json`), lint and format fixes (`biome`, `eslint`), structural search (`ast-grep`), `check --affected` (`tsc`; workspace diagnostics are not supported by either TypeScript engine; a version built on 2026-12-17 matched `tsc` but was a partial copy of it, so the owner dropped it: `check` says that importers are not checked).
- **Only a private extension of one server has it:** the fully expanded type (`Omit<…> & X`), move one symbol to a chosen file, write or read kind across files.
- **Astro:** skipped by the owner. The Astro server could answer for `.astro` and `.ts` files, at about 500 MB. Step 1 still adds the "not checked" note.
- **Browser checks after an edit:** runtime, not code knowledge.
- **Vue and Svelte:** none in the owner's projects.
- Rare, with own analysis: `test-context`, change signature, `impact` to entry points, `path <A> <B>`.

## Still open

1. The usage day and the rescan (D10 item 8). Done by the usage scan of 2026-12-10; it continues as the D11 rescan. Original text: after the scope is built, with groot offered to the agents. Subagents make 85% of the calls, so the instructions must reach subagents.
2. Adoption and trust: no model was asked "what makes you call `groot` instead of `grep`?" and "when do you check a tool's answer again?".
3. Custom servers by config (`groot server add`) would change the locked decision in §1 ("No config file. Only env vars."). Not in step 6; it needs a real case first.

---

## How this file changes

- Use the BMAD skills (e.g. `bmad-brainstorming`) to think about vision, scope or architecture. Write the outcome here.
- Implementation details do not go here. They live in OpenSpec: the open changes, and `openspec/specs/` after they ship.
- Part B is the one roadmap. When a step is agreed, add it to a build order in Part D in the same format as A8, and update "Current build order" at the top. When the roadmap changes, rewrite Part B; do not keep an old roadmap next to the new one.
