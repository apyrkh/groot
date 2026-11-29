# groot-mcp — Project Context & Roadmap

> Status: discovery done, 2026-11-28. No source code yet.
> This file is the single source of project context for humans and agents.
> **Part A is the locked v0.1 scope. Part B is vision only — nothing in Part B is committed.**

---

## 0. One-liner

`groot-mcp` is a low-token **LSP-over-MCP server** for CLI coding agents.
It gives any MCP client one small, language-agnostic set of code-intelligence tools ("one root interface for any language"), backed by real language servers.

### Who it is for

- **Primary users:** CLI coding agents (Claude Code, Codex CLI, Gemini CLI, Cursor agent, and others) running in a local repo.
- **Secondary users:** the humans who install it with one line (`bunx groot-mcp` / `npx groot-mcp`).

### Why it wins (positioning)

- **Works with any MCP client.** Claude Code's built-in `LSP` tool only works inside Claude Code.
- **Fewest tokens per answer.** Compact plain-text output, grouped and truncated with counts. Competitors return raw JSON or full source.
- **Agent-friendly addressing.** `file + line + symbol`, no exact columns needed.
- **Zero-config for TS/JS.** It uses the project's TypeScript when it can and falls back to a bundled server.
- **Small, stable tool surface.** Serena has a large surface that clashes with other servers' tool names. We stay small and grow through compound tools (Part B).

### Landscape (for reference)

- **Serena:** 40+ languages, symbol-level editing, Python, large tool surface.
- **cclsp:** multi-language, retries line/column combinations, rename with `dry_run`. It reports "not found" while the server is still indexing, and pylsp degrades over time.
- **mcp-language-server:** `definition` returns full source. One language server per process. Beta.
- **Claude Code `LSP` tool:** plugin-based, works only in Claude Code.

---

## 1. Locked decisions

| Topic | Decision |
|---|---|
| Positioning | Client-agnostic MCP. The main KPI is fewest tokens per answer |
| Symbol addressing | `file + line + symbol`, optional `column` / `occurrence` |
| `lsp_rename` | Applies edits to disk and returns a compact summary. `dryRun: true` previews |
| LSP binary | Project's server first (`node_modules/.bin`, PATH), then the bundled default |
| Default TS engine | `typescript-language-server` (proposed, confirmed by spike S1) |
| Language | TypeScript strict, Bun-first, Node fallback via a runtime adapter |
| Distribution | npm package with `bin`. Runs via `bunx` and `npx` |
| Output | Plain text, not JSON. 1-based `line:col`. Paths relative to the workspace root |
| Logging | `stderr` only. `stdout` is reserved for MCP JSON-RPC |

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
MCP stdio server (tools/*)  ──►  ToolCore (resolve → sync → request → format)
                                     │
                     ProviderRegistry key = (workspaceRoot, languageId)
                                     │
                 LanguageProvider (ts) ──► Engine (ts-ls | vtsls | tsgo later)
                                     │
                     LspClient (JSON-RPC over child stdio)
                                     │
                     DocumentStore (version, mtimeMs, size per URI)
                                     │
                     Runtime adapter (Bun.* | node:*): spawn, fs, which
````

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
- **Tool names:** `lsp_*` names mean "pure LSP". Future compound or hybrid tools use plain names (`symbol_brief`, `outline`), so v0.1 names never change meaning.

### Transport-agnostic core (keeps the Part B daemon + CLI option open)

**Required in v0.1** (built in `lsp-core`). The MCP stdio server is only one front-end. A later CLI or daemon front-end must reuse the core unchanged. v0.1 ships no CLI and no daemon.

- **`ToolCore.run(name, args, { root, signal }) → { text, isError }`:** no MCP SDK types inside the core. Only the MCP front-end maps this to `tools/call`.
- **Neutral argument spec:** each tool declares its arguments once, in one table. The MCP JSON schema is derived from it now, and CLI argv parsing can be derived from it later.
- **Explicit `root`:** it is passed in on every call. The core never reads `process.cwd()` or MCP `roots`. The front-end resolves the root (see "Workspace root").
- **Registry-owned lifecycle:** `ProviderRegistry` owns idle timers and `dispose()`, and can count clients later. Only the front-end reacts to stdin close or signals.
- **Injected dependencies:** logger and runtime adapter are passed in. No module-level singletons.

### Workspace root

- The MCP front-end resolves the root: from MCP `roots` if the client sends them, otherwise `process.cwd()`. It passes the root to `ToolCore`.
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

## A8. Build order

### Rules

- Each item is one OpenSpec change, on a branch with the same name, merged by one pull request.
- The state lives in OpenSpec and git, not here:
  - an item is **in progress** while its branch exists;
  - it is **done** when its change is archived on `main`.
- An item can start only when its `needs` are done.

### Items

1. `scaffold` (needs: —) — package with `bin`, strict tsconfig, lint, `bun run check`, runtime adapter, stderr logger, MCP stdio server with no tools, stdout purity test, CI on Bun and Node. Done when: `bunx` and `npx` start it and an MCP client lists zero tools.
2. `engine-spikes` (needs: scaffold) — spikes S1–S3 (A7). Scripts go in `spikes/`, not in `src/`. Done when: results are written into A4/A7. A change of the default engine goes to the user.
3. `lsp-core` (needs: engine-spikes) — A3 architecture (including the transport-agnostic core), the TS provider, the lifecycle part of A5, and a fake LSP server for tests. Done when: start, readiness, restart and exit are tested against the fake server and the real engine, and `ToolCore` has no MCP SDK imports and never reads `process.cwd()`.
4. `document-sync` (needs: lsp-core) — the A2 resolution rules and the sync part of A5. Done when: tests cover outside edits, drifted lines, several matches on a line, and non-ASCII lines.
5. `read-tools` (needs: document-sync) — `lsp_definition`, `lsp_hover`, `lsp_references`, with formatters and golden tests. Done when: golden tests pass on the single-package and monorepo fixtures.
6. `lsp-diagnostics` (needs: document-sync) — the diagnostics part of A5. Done when: a file edited on disk gets fresh diagnostics in the same call.
7. `lsp-rename` (needs: document-sync) — the rename-safety part of A5. Done when: a rename across packages is correct, and a concurrent edit aborts it with nothing written.
8. `release-v0-1` (needs: read-tools, lsp-diagnostics, lsp-rename) — the A6 exit criteria, the token benchmark, README install lines, a clean `npm pack`. Done when: A6 holds. Publishing to npm is the user's step.

---

# PART B — Future Vision (v0.2 → v1.0+, not committed)

Each item shows its value and effort for agents: H = high, M = medium, L = low.
Order is a proposal. Re-plan after the v0.1 token benchmark (done: see A6 results).

## v0.2 — "Agent-native" (compound tools + proof of polyglot)

- **`symbol_brief`** [H/M]: one call returns:
  - the definition location and signature,
  - the hover type,
  - the first doc line,
  - the reference count,
  - the top 5 callers (call hierarchy, falling back to references).
  It replaces 3–4 tool calls.
- **`outline`** [H/L]: a compact `documentSymbol` tree with line numbers. It lets the agent skip reading a whole file.
- **`lsp_workspace_symbol`** [M/L]: find a symbol by name when the agent has no file yet.
- **`lsp_implementations`, `lsp_type_definition`** [M/L].
- **`groot_status`** [M/L]: running servers, roots, TS version and source, warm-up state.
- **Python provider** [H/M]: basedpyright or pyright. It proves the `LanguageProvider` interface with a second language.
- **Bundled `SKILL.md`** [H/L]: a routing guide.
  - When to use groot instead of grep or read.
  - How to address symbols.
  - How to page results.
  - Installed with `groot-mcp skill install` into `.claude/skills/`. Exposed as an MCP prompt or resource for other clients.

## v0.3 — "Fix loop"

- **`lsp_code_action`** [H/M]: list and apply quick fixes, auto-imports, `organizeImports`, `fixAll`. Same disk-apply and guard rules as rename.
- **Diagnostics delta** [H/M]: after any groot edit, return only *new* and *fixed* diagnostics. This closes the edit → verify loop in one turn.
- **File/module rename** [M/M]: `willRenameFiles` / `_typescript.applyRenameFile`, which updates imports. This needs resource operations.
- **Go (gopls), Rust (rust-analyzer)** [H/M].
- **Polyglot auto-detect** [M/L]: root markers (`go.mod`, `Cargo.toml`, `pyproject.toml`, `pom.xml` / `build.gradle`) map to providers. One root can have many languages.
- **Native TS 7 engine** [M/M]: `tsc --lsp --stdio`. Make it the default when the workspace is on TS 7 and S1-style benchmarks agree.

## v0.4 — "Hybrid discovery"

- **Tree-sitter layer** [H/H]: instant outline and symbol candidates with no warm-up. Used when the LSP server is cold or missing, or for languages without a good LSP.
- **`find_symbol`** [H/M]: tree-sitter finds candidates fast, then LSP confirms them semantically. One tool, two engines, with a `source: syntax | semantic` tag in the output.
- **Java (jdtls)** [M/H]: heavy JVM start. Needs the readiness and memory work from v0.5.

## v0.5 — "Scale & isolation"

- **Multi-worktree isolation** [H/M]: parallel agents on `git worktree`s get separate servers keyed by realpath. Add a memory budget and LRU eviction of whole servers.
- **File watcher** [M/M]: `didChangeWatchedFiles` for created and deleted files. It removes the stat cost on big open sets.
- **Optional shared daemon** [M/H]: one warm server pool for many agent sessions over a local socket. It needs clear ownership and security rules. See the gated note below; it may move to v0.3.

### Gated note: shared daemon + CLI (research 2026-11-29)

Revisit only if spike S1 (A7) shows painful costs: cold start over ~5 s, or RSS over ~500 MB per server instance, or duplicate servers seen in real parallel-agent use. Otherwise it stays here.

**Gate open:** RSS (S1: 0.8–1.4 GB per server, cold start ~1.1–1.3 s). Decide at the post-v0.1 re-plan. The token benchmark is in (A6 results): about 3x fewer tokens overall, the largest wins on definition and rename in big files, ties or small losses on references and diagnostics in small projects.

- **Why:** a warm LSP shared by parallel sessions and subagents. Schema tokens are not the reason: the 5 v0.1 schemas cost ~1.0–1.3k tokens once per session, and Claude Code, Codex and Cursor already defer MCP schemas.
- **If the gate opens (b):** move "Shared daemon + CLI" to v0.3.
  - gopls `-remote=auto` model: one daemon per user, with roots keyed by realpath inside it.
  - A short socket path, mode 0700 (`$XDG_RUNTIME_DIR` or `$TMPDIR/groot-$UID/`; macOS allows at most 104 bytes), or a named pipe on Windows.
  - Version handshake: on a mismatch, start a version-suffixed daemon.
  - Liveness check by connecting, not by PID file. Exit after an idle time with no clients.
  - `groot status | stop`, and `GROOT_DAEMON=off|auto` (opt-in first).
  - Fall back to in-process when the socket is blocked. Codex and Claude Code Linux sandboxes block Unix sockets from Bash.
  - MCP stays the primary path. A CLI + bundled `SKILL.md` is the Bash-first option. Measured on macOS: a CLI call over a socket costs ~19 ms on Bun and ~32 ms on Node. `npx` per call is too slow.
- **Needs the user (c):**
  - moving the daemon earlier than v0.5;
  - a second bin or CLI front-end, which changes §1 Positioning, Distribution, and "stdout is MCP only";
  - any daemon in v0.1 (not recommended).

## v1.0 — "Stable contract"

- Tool schemas and output formats are versioned under semver. Golden tests are the contract.
- Config file `groot.config.json`: roots, engines, limits, per-language overrides.
- A public `LanguageProvider` plugin API, so third parties can ship providers as npm packages.
- A published benchmark suite: tokens, turns, and latency against grep/read and against other MCP servers.

## v1.0+ — ideas backlog

- **`change_impact`** [H/H]: "if I change this signature, what breaks?" It uses references, the type checker, and dry-run diagnostics.
- **`related_tests`** [H/M]: tests that cover a symbol, found through references from test files and naming rules.
- **Edit-with-verify** [H/M]: apply a text edit through groot and get the diagnostics delta back in the same call.
- **Semantic grep** [M/H]: type-aware search, such as "all calls passing a `Config`".
- **Dead-code / unused-export report** [M/M].
- **Token budget hint** [M/L]: a global `budget` parameter, so formatters pick the right detail level.
- **Remote or sandbox LSP** [L/H]: run servers in a container next to the agent's sandbox.

---

## How this file changes

- Use the BMAD skills (e.g. `bmad-brainstorming`) to think about vision, scope or architecture. Write the outcome here.
- Implementation details do not go here. They live in OpenSpec: the open changes, and `openspec/specs/` after they ship.
- After v0.1 ships, pick the next slice from Part B and add its build order here, in the same format as A8.
